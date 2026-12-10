// All eight Vaayu vehicle pricing engines, by vehicle code.
import { BikePricingEngine } from './bikePricingEngine';
import { Electric3WPricingEngine } from './electric3wPricingEngine';
import { AutoCngPricingEngine } from './autoCngPricingEngine';
import { TataAcePricingEngine } from './tataAcePricingEngine';
import { Pickup8ftPricingEngine } from './pickup8ftPricingEngine';
import { Pickup9ftPricingEngine } from './pickup9ftPricingEngine';
import { Truck14ftPricingEngine } from './truck14ftPricingEngine';
import { Truck17ftPricingEngine } from './truck17ftPricingEngine';
import { PricingRequest, PricingResult, VehicleCode, VehicleRateCard } from './vaayuPricingCore';

export * from './vaayuPricingCore';
export {
  BikePricingEngine, Electric3WPricingEngine, AutoCngPricingEngine, TataAcePricingEngine,
  Pickup8ftPricingEngine, Pickup9ftPricingEngine, Truck14ftPricingEngine, Truck17ftPricingEngine
};

export const ENGINES: Record<VehicleCode, { rateCard: VehicleRateCard; calculate(req: PricingRequest): PricingResult }> = {
  V_2W: BikePricingEngine,
  V_3W_ELECTRIC: Electric3WPricingEngine,
  V_AUTO_CNG: AutoCngPricingEngine,
  V_TATA_ACE: TataAcePricingEngine,
  V_PICKUP_8FT: Pickup8ftPricingEngine,
  V_PICKUP_9FT: Pickup9ftPricingEngine,
  V_14FT: Truck14ftPricingEngine,
  V_17FT: Truck17ftPricingEngine
};
