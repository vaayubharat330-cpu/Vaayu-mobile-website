const { effectiveCapacityKg } = require('../services/vehicleLimits');
// Fare estimate and trip creation. Branch logic is moved from server_production.js. Each matched route
// answers and returns true at once, so the router stops here, including when a guard has refused the request.
// Earlier fixes are kept: the delivery PIN uses crypto.randomInt, and a booking without a signed-in customer
// is refused with 401 rather than assigned a fixed customer ID.

const { paymentIntegrationService: defaultPaymentIntegrationService } = require('../services/ledger/paymentIntegrationService');
const customerScheduleService = require('../services/customerScheduleService');
const goodsPolicy = require('../services/goodsPolicy');
const driverAdjustmentSettlement = require('../services/driverAdjustmentSettlement');
const tripStops = require('../services/tripStops');

function createTripBookingRoutes({
  db, fareQuoteProvider, isAdminFeatureEnabled, idempotencyService, paymentProvider, otpService,
  orderIdService, portalContextService, metricsService, logger, dispatchService, DELIVERY_STATES,
  parseJsonBody, validateFields, isLatitude, isLongitude, enforceSecurityChecks, crypto, redisRateLimiter,
  paymentIntegrationService: injectedPaymentService
}) {
  const paymentService = injectedPaymentService || defaultPaymentIntegrationService;
  const stableStringify = value => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  };
  return async function handleTripBookingRoute(req, res, { pathname }) {
    if (pathname === '/api/trips/estimate' && req.method === 'POST') {
      let body = ''; req.on('data', chunk => { body += chunk; });
      req.on('end', async () => {
        const data = parseJsonBody(res, body); if (!data) return;
        const rateCheck = await redisRateLimiter.checkRateLimit(req, res, 'public:map');
        if (rateCheck.error && process.env.NODE_ENV === 'production') { res.writeHead(503, {'Content-Type':'application/json'}); return res.end(JSON.stringify({success:false,error:'Security rate limiting is unavailable.'})); }
        if (!rateCheck.allowed) { res.writeHead(429, {'Content-Type':'application/json'}); return res.end(JSON.stringify({success:false,error:rateCheck.message || 'Too many requests. Try again later.'})); }
        // A signed-in customer's token is read here so any unpaid cancellation fee shows in the estimate.
        if (req.headers.authorization) { if (!await enforceSecurityChecks(req, res, { routeName: 'trips:estimate' })) return; }
        if (data.vehicleId === 'v_17ft' && !isAdminFeatureEnabled('enable17ftTruck')) { res.writeHead(403, {'Content-Type':'application/json'}); return res.end(JSON.stringify({success:false,error:'The 17ft truck category is currently disabled.'})); }
        const pLat=Number(data.pickupLat),pLng=Number(data.pickupLng),dLat=Number(data.dropLat),dLng=Number(data.dropLng);
        if ([[pLat,pLng],[dLat,dLng]].some(([lat,lng])=>!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)) { res.writeHead(400, {'Content-Type':'application/json'}); return res.end(JSON.stringify({success:false,error:'Valid pickup and drop coordinates are required.'})); }
        const helperCount=Math.min(1,Math.max(0,parseInt(data.helperCount||0,10)||0)),extraDropsCount=parseInt(data.extraDropsCount||0,10),waitingTimeMinutes=isAdminFeatureEnabled('enableWaitingTimeBilling')?parseInt(data.waitingTimeMinutes||0,10):0;
        const stopCheck=tripStops.normalizeStops(data.intermediateStops);if(!stopCheck.ok){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,error:stopCheck.error}));}
        const quote=await fareQuoteProvider.getFareQuote(pLat,pLng,dLat,dLng,{vehicleId:data.vehicleId,helperCount,extraDropsCount,isOutstation:Boolean(data.isOutstation),intermediateStops:stopCheck.stops,waitingTimeMinutes,roundTrip:data.roundTrip===true,customerKey:req.user?req.user.id:'',addOnIds:Array.isArray(data.addOnIds)?data.addOnIds:[]});
        if(!quote.success){res.writeHead(quote.code==='INVALID_VEHICLE'?400:403,{'Content-Type':'application/json'});return res.end(JSON.stringify(quote));}
        // A signed-in customer sees any unpaid cancellation fee before booking, not after.
        if(req.user&&db.getCustomerDues){const fee=db.getCustomerDues(req.user.id).reduce((t,d)=>t+Number(d.rupees||0),0);if(fee>0)quote.previousCancellationFee=fee;}
        res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(quote));
      }); return true;
    }

    if (pathname === '/api/trips/create' && req.method === 'POST') {
      let body=''; req.on('data',chunk=>{body+=chunk;});
      req.on('end',async()=>{
        let idempotencyOwned=false,idempotencyFinalized=false,effKey=null,bookingFingerprint=null,walletEscrowCreated=false,tripPersisted=false;
        let walletEscrowKey=null,tempOrderIdForRollback=null;
        try {
          const secPassed=await enforceSecurityChecks(req,res,{routeName:'trips:create',requiredRoles:['CUSTOMER','ADMIN','SUPER_ADMIN']}); if(!secPassed)return;
          const data=parseJsonBody(res,body); if(!data)return; data.customerId=req.user.id;
          
          if(data.vehicleId==='v_17ft'&&!isAdminFeatureEnabled('enable17ftTruck')){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,error:'The 17ft truck category is currently disabled.'}));}
          effKey=data.idempotencyKey||(req.headers?req.headers['x-idempotency-key']:null);
          // Keys are scoped to the caller (one customer's key can never replay another customer's booking)
          // and bound to a fingerprint of the payload (a reused key with a different payload is rejected).
          if(effKey){effKey=`trips:create:${req.user.id}:${effKey}`;const{idempotencyKey:_ik,customerId:_cid,...fpSource}=data;bookingFingerprint=crypto.createHash('sha256').update(stableStringify(fpSource)).digest('hex');}
          if(effKey){const existing=await idempotencyService.findExistingResponse(effKey,{fingerprint:bookingFingerprint});if(existing.found){res.writeHead(existing.statusCode,{'Content-Type':'application/json'});return res.end(typeof existing.body==='string'?existing.body:JSON.stringify(existing.body));}idempotencyOwned=true;}
          const coord=v=>(typeof v==='string'&&v.trim()!==''?Number(v):v);const pLat=coord(data.pickupLat),pLng=coord(data.pickupLng),dLat=coord(data.dropLat),dLng=coord(data.dropLng);
          if(!validateFields(res,[[isLatitude(pLat),'pickupLat must be a valid latitude'],[isLongitude(pLng),'pickupLng must be a valid longitude'],[isLatitude(dLat),'dropLat must be a valid latitude'],[isLongitude(dLng),'dropLng must be a valid longitude']]))return;
          // A booking must name a vehicle and both addresses: silently defaulting would charge for a vehicle nobody chose.
          if(!validateFields(res,[[typeof data.vehicleId==='string'&&data.vehicleId.trim()!=='','vehicleId is required - choose a vehicle'],[typeof data.pickupAddress==='string'&&data.pickupAddress.trim()!=='','pickupAddress is required'],[typeof data.dropAddress==='string'&&data.dropAddress.trim()!=='','dropAddress is required']]))return;
          const receiverName=typeof data.receiverName==='string'&&data.receiverName.trim()?data.receiverName.trim().slice(0,80):null;
          const receiverPhoneDigits=data.receiverPhone==null||data.receiverPhone===''?null:String(data.receiverPhone).replace(/\D/g,'').slice(-10);
          if(!validateFields(res,[[receiverPhoneDigits===null||/^[6-9]\d{9}$/.test(receiverPhoneDigits),'receiverPhone must be a valid 10-digit Indian mobile number']]))return;
          const receiverPhone=receiverPhoneDigits;
          const vehicleId=data.vehicleId||'v_ace',helperCount=Math.min(1,Math.max(0,parseInt(data.helperCount||0,10)||0)),extraDropsCount=parseInt(data.extraDropsCount||0,10),waitingTimeMinutes=isAdminFeatureEnabled('enableWaitingTimeBilling')?parseInt(data.waitingTimeMinutes||0,10):0,driverTip=Math.max(0,parseInt(data.driverTip||0,10));
          const stopCheck=tripStops.normalizeStops(data.intermediateStops,{withCodes:true});if(!stopCheck.ok){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,error:stopCheck.error}));}
          const intermediateStops=stopCheck.stops;
          const goodsCategory=data.goodsCategory?String(data.goodsCategory).slice(0,80):null,isFragile=Boolean(data.isFragile),goodsNotes=data.goodsNotes||'',dispatchMode=String(data.dispatchMode||'NOW').toUpperCase()==='SCHEDULED'?'SCHEDULED':'NOW';
          // Prohibited goods: the customer's declaration, and the goods description itself.
          const declaredRaw=data.prohibitedItemsDeclared;const declared=declaredRaw===true||declaredRaw==='true'?true:(declaredRaw===false||declaredRaw==='false'?false:undefined);
          const goodsCheck=goodsPolicy.checkGoods({declared,goodsCategory,goodsNotes});
          if(!goodsCheck.ok){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,code:goodsCheck.code,error:goodsCheck.error,item:goodsCheck.item||null}));}
          const goodsDeclaration=goodsPolicy.declarationRecord(declared);
          // A scheduled booking is held until shortly before its slot; a NOW booking carries no slot at all.
          let scheduledDate=null,scheduledTimeSlot=null,scheduledFor=null,dispatchAt=null;
          if(dispatchMode==='SCHEDULED'){const sched=customerScheduleService.validateSchedule(data.scheduledDate,data.scheduledTimeSlot);if(!validateFields(res,[[sched.ok,sched.error]]))return;scheduledDate=String(data.scheduledDate);scheduledTimeSlot=String(data.scheduledTimeSlot).trim();scheduledFor=sched.scheduledFor;dispatchAt=sched.dispatchAt;}
          const quoteRes=await fareQuoteProvider.getFareQuote(pLat,pLng,dLat,dLng,{vehicleId,helperCount,extraDropsCount,intermediateStops,waitingTimeMinutes,roundTrip:data.roundTrip===true,customerKey:req.user?req.user.id:'',addOnIds:Array.isArray(data.addOnIds)?data.addOnIds:[]});
          if(!quoteRes.success){res.writeHead(quoteRes.code==='INVALID_VEHICLE'?400:403,{'Content-Type':'application/json'});return res.end(JSON.stringify(quoteRes));}
          // Outstation is decided by the server from the city boundary (Outer Ring Road) and the route length.
          const isOutstation=Boolean(quoteRes.isOutstation),leavesCity=Boolean(quoteRes.leavesCity);
          if(isOutstation&&!isAdminFeatureEnabled('enableOutstation')){res.writeHead(403,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,code:'OUTSTATION_DISABLED',error:'Outstation bookings are currently disabled.'}));}
          // Pickup and drop at the same spot is a mistake, not a delivery.
          if(Number(quoteRes.distanceKm)<0.2){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,code:'PICKUP_EQUALS_DROP',error:'Pickup and drop are the same place. Please choose a different drop address.'}));}
          // Declared weight must fit the vehicle (a bike carries up to 15 kg).
          const goodsWeightKg=data.goodsWeightKg==null||data.goodsWeightKg===''?null:Number(data.goodsWeightKg);
          if(goodsWeightKg!==null){const veh=(db.getVehicles?db.getVehicles():[]).find(v=>v.id===vehicleId);if(!Number.isFinite(goodsWeightKg)||goodsWeightKg<=0){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,code:'INVALID_WEIGHT',error:'Please enter the weight of the goods in kg.'}));}const capKg=veh?effectiveCapacityKg(veh):0;if(veh&&capKg>0&&goodsWeightKg>capKg){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,code:'OVER_CAPACITY',error:`${veh.name} carries up to ${capKg} kg. Your goods weigh ${goodsWeightKg} kg. Choose a bigger vehicle.`,capacityKg:capKg}));}}
          // Each vehicle type has a distance limit (a bike does not carry goods 80 km).
          if(quoteRes.selectedEstimate&&quoteRes.selectedEstimate.serviceable===false){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,code:'VEHICLE_DISTANCE_LIMIT',error:quoteRes.selectedEstimate.unavailableReason,maxTripKm:quoteRes.selectedEstimate.maxTripKm,distanceKm:quoteRes.distanceKm}));}
          const vehicleEstimate=quoteRes.selectedEstimate,pickupOtp=crypto.randomInt(1000,10000).toString(),deliveryOtp=crypto.randomInt(1000,10000).toString();
          const openDues=(req.user&&db.getCustomerDues)?db.getCustomerDues(req.user.id):[],previousCancellationFee=openDues.reduce((t,d)=>t+Number(d.rupees||0),0);const finalFareBreakdown={...vehicleEstimate.fareBreakdown,driverTip,...(previousCancellationFee>0?{previousCancellationFee}:{})},finalTotalFare=vehicleEstimate.totalFare+driverTip+previousCancellationFee;
          const customerId=req.user&&req.user.id;if(!customerId){res.writeHead(401,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,error:'Sign in to book a trip.'}));}
          const portalContext=req.portalContext||portalContextService.extractPortalContext(req);
          const tempOrderId=orderIdService.generateOrderId({portal:portalContext.portalId,category:data.isRecurring?'RECURRING':(data.isEmergency?'EMERGENCY':(dispatchMode==='SCHEDULED'?'SCHEDULED':'EXPRESS')),region:'HYD'}); tempOrderIdForRollback=tempOrderId;
          const paymentMethod=String(data.paymentMethod||'CASH_ON_DELIVERY').toUpperCase();
          const isCashPayment=['CASH','COD','CASH_ON_DELIVERY'].includes(paymentMethod);
          if(paymentMethod!=='WALLET'&&!isCashPayment){
            if(effKey) await idempotencyService.abortResponse(effKey);
            idempotencyOwned=false;
            res.writeHead(402,{'Content-Type':'application/json'});
            return res.end(JSON.stringify({success:false,error:{code:'PAYMENT_METHOD_NOT_READY',message:'This payment method is not enabled for booking yet. Use CASH_ON_DELIVERY or WALLET.'}}));
          }
          let paymentInfo;
          if(paymentMethod==='WALLET'){
            const farePaise=Math.round(Number(finalTotalFare)*100);walletEscrowKey=effKey?`VAAYU:${effKey}:ESCROW`:`VAAYU:${tempOrderId}:ESCROW`;
            const escrowResult=await paymentService.reserveEscrow({tripId:tempOrderId,orderId:tempOrderId,customerId,amountPaise:farePaise,idempotencyKey:walletEscrowKey});
            if(!escrowResult.success){const short=/INSUFFICIENT/i.test(String(escrowResult.error?.code||''))||/insufficient/i.test(String(escrowResult.error?.message||''));let balanceRs=null;if(short){try{balanceRs=+((await paymentService.getCustomerBalancePaise(customerId))/100).toFixed(2);}catch(_){}}res.writeHead(402,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,error:short?{code:'INSUFFICIENT_WALLET_BALANCE',message:`Wallet balance${balanceRs!==null?` ₹${balanceRs}`:''} is less than the fare ₹${finalTotalFare}. Top up your wallet or pay cash on delivery.`,walletBalance:balanceRs,fare:finalTotalFare}:{code:escrowResult.error?.code||'WALLET_PAYMENT_FAILED',message:escrowResult.error?.message||'Wallet payment could not be completed.'}}));}
            walletEscrowCreated=true;
            paymentInfo={success:true,provider:'VAAYU_WALLET',status:'PAID',requiresPayment:false,isPaid:true,deferred:false,orderId:tempOrderId,amount:finalTotalFare,paymentMethod,timestamp:new Date().toISOString(),escrow:escrowResult};
          } else paymentInfo=await paymentProvider.processPayment(tempOrderId,finalTotalFare,paymentMethod);
          const newTrip={id:tempOrderId,tripId:tempOrderId,customerId,receiverName,receiverPhone,customerName:data.senderName||(req.user?req.user.name:null),customerPhone:data.senderPhone||(req.user?req.user.phone:null),vehicleId,vehicleName:vehicleEstimate.vehicleName,isOutstation,leavesCity,goodsCategory,goodsWeightKg,isFragile,goodsNotes,goodsDeclaration,dispatchMode,scheduledDate,scheduledTimeSlot,scheduledFor,dispatchAt,pickupAddress:data.pickupAddress||'Custom Pickup Location',pickupLat:pLat,pickupLng:pLng,dropAddress:data.dropAddress||'Custom Drop Location',dropLat:dLat,dropLng:dLng,intermediateStops,roundTrip:Boolean(quoteRes.roundTrip),distanceKm:quoteRes.distanceKm,durationMin:quoteRes.durationMin,fareBreakdown:finalFareBreakdown,totalFare:finalTotalFare,fareProvider:quoteRes.provider,paymentInfo,pickupOtp,deliveryOtp,trackingToken:crypto.randomBytes(32).toString('base64url'),version:1,status:DELIVERY_STATES.CREATED,driver:null,createdAt:new Date().toISOString()};
          orderIdService.attachInternalValues(newTrip,portalContext);
          db.createTrip(newTrip);
          await db.waitForCommit();
          tripPersisted=true;
          if(previousCancellationFee>0&&db.markCustomerDuesCollected)db.markCustomerDuesCollected(customerId,newTrip.id);if(previousCancellationFee>0){try{await db.waitForCommit();await driverAdjustmentSettlement.settleCollectedDues({db,paymentService,onOrderId:newTrip.id});}catch(_){}}
          try{for(const st of intermediateStops){if(st.contactPhone&&st.stopOtp)otpService.recordDeliveryOtp(st.contactPhone,st.stopOtp,newTrip.id,'TRIP_STOP');}}catch(_){ }
          try{const otpRecipientPhone=newTrip.receiverPhone||req.user?.phone||newTrip.customerPhone||null;otpService.recordDeliveryOtp(otpRecipientPhone,deliveryOtp,newTrip.id,'TRIP_DELIVERY');}catch(_){ }
          metricsService.increment('orders_created_total');logger.info('order_created',`New trip order created ${newTrip.id}`,{orderId:newTrip.id,customerId:newTrip.customerId});
          const dispatchRes=customerScheduleService.isHeldForSchedule(newTrip)?{success:true,status:'SCHEDULED',scheduledFor,dispatchAt,message:`Scheduled for ${scheduledDate} ${scheduledTimeSlot}. Drivers are contacted ${customerScheduleService.DISPATCH_LEAD_MIN} minutes before the slot.`}:await dispatchService.findAndOfferDriver(newTrip.id);const createdTrip=db.getTripById(newTrip.id);
          const responseTrip={...(createdTrip||newTrip)}; // OTP visibility is enforced per viewer by tripSecretRedaction
          const responsePayload={success:true,trip:responseTrip,dispatch:dispatchRes};
          if(effKey){await idempotencyService.saveResponse(effKey,newTrip.id,200,responsePayload,{fingerprint:bookingFingerprint});idempotencyFinalized=true;}
          res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify(responsePayload));
        } catch(err){
          logger.error('trip_booking_failed',err.message,{idempotencyKey:effKey});
          if(walletEscrowCreated&&!tripPersisted&&tempOrderIdForRollback){try{await paymentService.refundTrip({tripId:tempOrderIdForRollback,amountPaise:null,reason:'Booking persistence failed before trip creation',idempotencyKey:`${walletEscrowKey}:ROLLBACK`});}catch(refundError){logger.error('trip_booking_escrow_rollback_failed',refundError.message,{tripId:tempOrderIdForRollback});}}
          if(!res.writableEnded){res.writeHead(500,{'Content-Type':'application/json'});return res.end(JSON.stringify({success:false,error:'Trip booking could not be completed.'}));}
        } finally {if(effKey&&idempotencyOwned&&!idempotencyFinalized){try{await idempotencyService.abortResponse(effKey);}catch(_){}}}
      }); return true;
    }
    return false;
  };
}
module.exports={createTripBookingRoutes};