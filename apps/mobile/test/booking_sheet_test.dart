import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/presentation/common/widgets/vaayu_button.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/persistence/local_persistence_service.dart';
import 'package:vaayu_mobile/core/projection/projection_store.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/core/theme/vaayu_theme.dart';
import 'package:vaayu_mobile/domain/customer/customer_trip_service.dart';
import 'package:vaayu_mobile/presentation/screens/customer/customer_booking_sheet.dart';
import 'package:vaayu_mobile/presentation/screens/customer/customer_landing_screen.dart';
import 'package:vaayu_mobile/presentation/screens/customer/customer_home_fresh.dart';
import 'package:vaayu_mobile/presentation/state/customer_trip_controller.dart';

/// The booking screen uses the server's address search and vehicle list; nothing is pre-filled.
/// Every estimate request the fake server received, in order.
final estimateBodies = <Map<String, dynamic>>[];

void main() {
  late List<RequestOptions> requests;

  CustomerTripController controllerAgainst({bool connectionFails = false, bool bikeBlocked = false}) {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((options) async {
      requests.add(options);
      if (connectionFails) {
        throw DioException(requestOptions: options, type: DioExceptionType.connectionTimeout);
      }
      if (options.path.endsWith('/api/vehicles')) {
        return _json(200, {
          'success': true,
          'vehicles': [
            {'id': 'v_2w', 'name': 'VAAYU Express (2W)', 'capacityKg': 20, 'description': 'Documents and small parcels'},
            {'id': 'v_ace', 'name': 'VAAYU Ace (Tata Ace 7ft)', 'capacityKg': 750, 'description': 'Home shifting'},
          ],
        });
      }
      if (options.path.endsWith('/api/geocoding/search')) {
        final q = options.queryParameters['q'].toString().toLowerCase();
        final place = q.contains('kuk')
            ? {'name': 'KPHB Colony, Kukatpally, Hyderabad', 'title': 'KPHB Colony', 'subtitle': 'Kukatpally, Hyderabad', 'lat': 17.485, 'lng': 78.404}
            : {'name': 'Charminar, Old City, Hyderabad', 'title': 'Charminar', 'subtitle': 'Old City, Hyderabad', 'lat': 17.361, 'lng': 78.474};
        return _json(200, {'success': true, 'results': [place]});
      }
      if (options.path.endsWith('/api/trips/estimate')) {
        estimateBodies.add(Map<String, dynamic>.from(options.data as Map));
        if (bikeBlocked) {
          final asked = Map<String, dynamic>.from(options.data as Map)['vehicleId'];
          return _json(200, {
            'success': true,
            'estimatedFare': asked == 'v_ace' ? 4017.0 : 1515.0,
            'distanceKm': 109.5,
            'durationMins': 107.0,
            'estimates': [
              {'vehicleId': 'v_2w', 'totalFare': 1515, 'serviceable': false, 'unavailableReason': 'VAAYU Express (2W) is for city deliveries only.'},
              {'vehicleId': 'v_ace', 'totalFare': 4017, 'serviceable': true},
            ],
          });
        }
        return _json(200, {'success': true, 'estimatedFare': 212.0, 'distanceKm': 16.2, 'durationMins': 41.0});
      }
      return _json(404, {'success': false, 'error': 'not found'});
    });
    final api = ApiClient(
      baseUrl: 'http://test.local',
      tokenProvider: SessionManager(storage: InMemorySecureStorageService()),
      idempotencyManager: IdempotencyManager(),
      dio: dio,
    );
    final store = LocalTripProjectionStore();
    final service = CustomerTripService(
      apiClient: api,
      projectionStore: store,
      persistenceService: InMemoryLocalPersistenceService(),
      idempotencyManager: IdempotencyManager(),
    );
    return CustomerTripController(tripService: service, projectionStore: store);
  }

  Widget host(CustomerTripController c) => MaterialApp(
        theme: VaayuTheme.dark(),
        home: Scaffold(body: CustomerBookingSheet(controller: c, myName: 'Asha Rao', myPhone: '+91 98765 00001')),
      );

  setUp(() => requests = []);

  Future<void> pick(WidgetTester tester, Key row, String typed) async {
    await tester.tap(find.byKey(row));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('address_search_field')), typed);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('address_result_0')));
    await tester.pumpAndSettle();
  }

  Future<void> next(WidgetTester tester) async {
    await tester.ensureVisible(find.byKey(const Key('booking_next')));
    await tester.tap(find.byKey(const Key('booking_next')));
    await tester.pumpAndSettle();
  }

  Future<void> fillParcel(WidgetTester tester, {String weight = 'weight_15'}) async {
    for (final k in [weight, 'goods_Documents', 'prohibited_declaration']) {
      await tester.ensureVisible(find.byKey(ValueKey(k)));
      await tester.tap(find.byKey(ValueKey(k)));
      await tester.pumpAndSettle();
    }
  }

  /// Both addresses, then straight on to the vehicle step (the vehicle comes before people and parcel).
  Future<void> toVehicles(WidgetTester tester) async {
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
  }

  /// On the sender and receiver step: tick "I am the sender" and "I am the receiver".
  Future<void> meBoth(WidgetTester tester) async {
    for (final k in ['sender_is_me', 'receiver_is_me']) {
      await tester.ensureVisible(find.byKey(ValueKey(k)));
      await tester.tap(find.byKey(ValueKey(k)));
      await tester.pumpAndSettle();
    }
  }

  /// From the vehicle step through people to the parcel step.
  Future<void> toParcel(WidgetTester tester) async {
    await toVehicles(tester);
    await next(tester);
    await meBoth(tester);
    await next(tester);
  }

  testWidgets('starts empty, lists the server vehicles, and prices only after both addresses are chosen', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();

    expect(find.text('Where should the driver collect the parcel?'), findsOneWidget);
    expect(find.text('Where should it be delivered?'), findsOneWidget);
    expect(find.byKey(const ValueKey('booking_step_header')), findsOneWidget);
    expect(find.text('Where to?'), findsOneWidget);
    expect(find.text('Step 1 of 5'), findsNothing, reason: 'the step number is no longer shown');
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull,
        reason: 'cannot continue without addresses');
    expect(find.textContaining('Charminar'), findsNothing);
    expect(requests.where((r) => r.path.endsWith('/api/trips/estimate')), isEmpty);

    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    expect(find.text('Charminar, Old City, Hyderabad'), findsOneWidget);
    expect(requests.where((r) => r.path.endsWith('/api/trips/estimate')), isEmpty);

    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    expect(find.text('KPHB Colony, Kukatpally, Hyderabad'), findsOneWidget);
    expect(find.text('Select vehicle'), findsOneWidget, reason: 'the addresses lead straight to the vehicles');
    await next(tester);
    expect(find.text('Choose a vehicle'), findsOneWidget);
    expect(find.text('Vaayu Express (2W)'), findsOneWidget);
    expect(find.text('Up to 750 kg • Home shifting'), findsOneWidget);

    final estimate = requests.lastWhere((r) => r.path.endsWith('/api/trips/estimate'));
    final body = Map<String, dynamic>.from(estimate.data as Map);
    expect(body['vehicleId'], 'v_2w');
    expect(find.text('₹212'), findsWidgets);
  });

  testWidgets('step 1: a line between pickup and drop; shortcuts only until both addresses are set; no nearby line', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('pickup_drop_divider')), findsOneWidget);
    expect(find.byKey(const ValueKey('quick_book_later')), findsOneWidget);
    expect(find.byKey(const ValueKey('quick_outstation')), findsOneWidget);
    expect(find.byKey(const ValueKey('quick_bike')), findsOneWidget);
    expect(find.textContaining('free near the pickup'), findsNothing);
    expect(find.byKey(const Key('booking_step_hint')), findsNothing, reason: 'no notes above the button');

    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    expect(find.byKey(const ValueKey('booking_quick_options')), findsNothing);
    expect(find.byKey(const ValueKey('nearby_summary')), findsNothing);
  });

  testWidgets('Book later box beside pickup and drop: pick a day and time, the box shows it; Book now instead clears it', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('route_book_later')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('route_book_later')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('later_sheet')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('later_done')));
    await tester.pumpAndSettle();
    final inBox = find.descendant(of: find.byKey(const ValueKey('route_book_later')), matching: find.text('Book later'));
    expect(inBox, findsNothing, reason: 'the box shows the chosen day and time');
    await tester.tap(find.byKey(const ValueKey('route_book_later')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('later_now_instead')));
    await tester.pumpAndSettle();
    expect(find.descendant(of: find.byKey(const ValueKey('route_book_later')), matching: find.text('Book later')), findsOneWidget);
  });

  testWidgets('Book later: date and time first, then the addresses, then the vehicle', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('quick_book_later')));
    await tester.pumpAndSettle();
    expect(find.text('When should the driver come?'), findsOneWidget);
    expect(find.byKey(const ValueKey('when_date')), findsOneWidget);

    await next(tester);
    expect(find.text('Where to?'), findsOneWidget);
    expect(find.byKey(const ValueKey('booking_quick_options')), findsNothing);
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    expect(find.text('Choose a vehicle'), findsOneWidget);

    // Back to the start leaves the later path.
    for (var i = 0; i < 3; i++) {
      await tester.tap(find.byKey(const Key('booking_back')));
      await tester.pumpAndSettle();
    }
    expect(find.byKey(const ValueKey('booking_quick_options')), findsNothing, reason: 'addresses are still set');
    expect(find.text('Where to?'), findsOneWidget);
  });

  testWidgets('Outstation: city, date and time, addresses, then one-way or return; return goes back to the pickup', (tester) async {
    estimateBodies.clear();
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('quick_outstation')));
    await tester.pumpAndSettle();
    expect(find.text('Which city is it going to?'), findsOneWidget);
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull, reason: 'a city must be chosen');
    await tester.tap(find.byKey(const ValueKey('city_Vijayawada')));
    await tester.pumpAndSettle();
    await next(tester);
    expect(find.text('When should the driver come?'), findsOneWidget);
    await next(tester);
    expect(find.text('Where in Vijayawada should it be delivered?'), findsOneWidget);
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    expect(find.text('One-way or return?'), findsOneWidget);
    expect(estimateBodies.last.containsKey('roundTrip'), isFalse);

    await tester.tap(find.byKey(const ValueKey('trip_return')));
    await tester.pumpAndSettle();
    final body = estimateBodies.last;
    expect(body['roundTrip'], isTrue);
    expect((body['intermediateStops'] as List).length, 1, reason: 'the drop becomes a stop on the way');
    expect(body['dropLat'], body['pickupLat'], reason: 'the trip ends back at the pickup');
    expect(find.text('Select vehicle'), findsOneWidget);
    await next(tester);
    expect(find.text('Choose a vehicle'), findsOneWidget);
    expect(find.byKey(const ValueKey('outstation_charges')), findsOneWidget);
  });

  testWidgets('Bike chosen up front skips the vehicle screen and limits the parcel weight', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('quick_bike')));
    await tester.pumpAndSettle();
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    expect(find.text('Select vehicle'), findsNothing);
    await next(tester);
    expect(find.text('Sender and receiver'), findsOneWidget);
    await meBoth(tester);
    await next(tester);
    expect(find.text('What are you sending?'), findsWidgets);
    expect(tester.widget<ChoiceChip>(find.byKey(const ValueKey('weight_100'))).onSelected, isNull);
    final last = requests.lastWhere((r) => r.path.endsWith('/api/trips/estimate'));
    expect(Map<String, dynamic>.from(last.data as Map)['vehicleId'], 'v_2w');
  });

  testWidgets('when the default bike cannot do the trip, the next vehicle that can is chosen and priced', (tester) async {
    await tester.pumpWidget(host(controllerAgainst(bikeBlocked: true)));
    await tester.pumpAndSettle();
    await toVehicles(tester);
    await tester.pumpAndSettle();

    final last = requests.lastWhere((r) => r.path.endsWith('/api/trips/estimate'));
    expect(Map<String, dynamic>.from(last.data as Map)['vehicleId'], 'v_ace');
    expect(find.text('₹1515'), findsNothing);
    expect(find.text('₹4017'), findsWidgets);
    expect(find.byKey(const Key('booking_vehicle_blocked')), findsNothing);
  });

  testWidgets('sender and receiver: nothing pre-filled; a tick fills in the customer, unticking clears it', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await toVehicles(tester);
    await next(tester);
    expect(find.text('Sender and receiver'), findsOneWidget);
    expect(tester.widget<CheckboxListTile>(find.byKey(const ValueKey('sender_is_me'))).value, isFalse);
    expect(tester.widget<CheckboxListTile>(find.byKey(const ValueKey('receiver_is_me'))).value, isFalse);
    expect(tester.widget<TextField>(find.byKey(const ValueKey('sender_name_field'))).controller!.text, isEmpty);
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull, reason: 'both people are needed');

    await tester.tap(find.byKey(const ValueKey('sender_is_me')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const ValueKey('sender_name_field'))).controller!.text, 'Asha Rao');
    expect(tester.widget<TextField>(find.byKey(const ValueKey('sender_phone_field'))).controller!.text, '9876500001');

    // Someone else receives it: their name and a valid mobile number are both needed.
    await tester.enterText(find.byKey(const ValueKey('receiver_name_field')), 'Ravi');
    await tester.pumpAndSettle();
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull);
    await tester.enterText(find.byKey(const ValueKey('receiver_phone_field')), '9123456780');
    await tester.pumpAndSettle();
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNotNull);

    await tester.tap(find.byKey(const ValueKey('sender_is_me')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const ValueKey('sender_name_field'))).controller!.text, isEmpty);
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull);
  });

  testWidgets('weights the chosen vehicle cannot carry are greyed out; a bigger vehicle allows them', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await toParcel(tester);
    expect(find.textContaining('to book.'), findsNothing, reason: 'no notes under the parcel step');
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull);
    expect(tester.widget<ChoiceChip>(find.byKey(const ValueKey('weight_100'))).onSelected, isNull, reason: 'the bike carries up to 20 kg');

    // Back to the vehicles, choose the Ace, and the heavier weights open up.
    for (var i = 0; i < 2; i++) {
      await tester.tap(find.byKey(const Key('booking_back')));
      await tester.pumpAndSettle();
    }
    await tester.tap(find.text('Vaayu Ace (Tata Ace 7ft)'));
    await tester.pumpAndSettle();
    await next(tester);
    await next(tester);
    expect(tester.widget<ChoiceChip>(find.byKey(const ValueKey('weight_100'))).onSelected, isNotNull);
    await fillParcel(tester, weight: 'weight_100');
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNotNull);
  });

  testWidgets('the price names its vehicle and booking waits for the goods type', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    expect(find.text('for Vaayu Express (2W)'), findsOneWidget);
    await next(tester);
    await meBoth(tester);
    await next(tester);
    await tester.ensureVisible(find.byKey(const ValueKey('weight_15')));
    await tester.tap(find.byKey(const ValueKey('weight_15')));
    await tester.pumpAndSettle();
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull, reason: 'the goods type is still missing');
    await tester.ensureVisible(find.byKey(const ValueKey('goods_Electronics')));
    await tester.tap(find.byKey(const ValueKey('goods_Electronics')));
    await tester.pumpAndSettle();
    await fillParcel(tester);
    await next(tester);
    expect(find.text('Review and book'), findsWidgets);
    expect(find.text('for Vaayu Express (2W)'), findsOneWidget);
  });

  testWidgets('booking waits for the no-prohibited-items tick, and the banned list opens', (tester) async {
    await tester.pumpWidget(host(controllerAgainst()));
    await tester.pumpAndSettle();
    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    await next(tester);
    await meBoth(tester);
    await next(tester);
    await tester.ensureVisible(find.byKey(const ValueKey('weight_15')));
    await tester.tap(find.byKey(const ValueKey('weight_15')));
    await tester.ensureVisible(find.byKey(const ValueKey('goods_Documents')));
    await tester.tap(find.byKey(const ValueKey('goods_Documents')));
    await tester.pumpAndSettle();
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull, reason: 'the declaration is still missing');

    await tester.ensureVisible(find.byKey(const ValueKey('prohibited_list_button')));
    await tester.tap(find.byKey(const ValueKey('prohibited_list_button')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Gas cylinders'), findsOneWidget);
    Navigator.of(tester.element(find.byKey(const ValueKey('prohibited_list_sheet')))).pop();
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.byKey(const ValueKey('prohibited_declaration')));
    await tester.tap(find.byKey(const ValueKey('prohibited_declaration')));
    await tester.pumpAndSettle();
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNotNull);
  });

  testWidgets('a new booking does not show the price left from the previous one', (tester) async {
    final c = controllerAgainst();
    await tester.pumpWidget(host(c));
    await tester.pumpAndSettle();
    await toVehicles(tester);
    expect(find.text('₹212'), findsWidgets);

    // The customer finishes that booking and opens a fresh sheet with empty addresses.
    await tester.pumpWidget(const MaterialApp(home: SizedBox()));
    await tester.pumpWidget(host(c));
    await tester.pumpAndSettle();
    expect(find.text('Where should the driver collect the parcel?'), findsOneWidget);
    expect(find.text('₹212'), findsNothing);
  });

  testWidgets('a server that cannot be reached gives a plain message, not a technical one', (tester) async {
    await tester.pumpWidget(host(controllerAgainst(connectionFails: true)));
    await tester.pumpAndSettle();

    expect(find.textContaining("Can't reach Vaayu right now"), findsOneWidget);
    expect(find.textContaining('RequestOptions'), findsNothing);
  });

  testWidgets('helper: only on the sender and receiver step, one person at most, and each change asks the server for a new price', (tester) async {
    estimateBodies.clear();
    final c = controllerAgainst();
    await tester.pumpWidget(host(c));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('booking_helpers_row')), findsNothing);
    await toVehicles(tester);
    // Not on the vehicle step.
    expect(find.byKey(const Key('booking_helpers_row')), findsNothing);
    await next(tester);
    await tester.ensureVisible(find.byKey(const Key('booking_helper_switch')));
    expect(estimateBodies.last['helperCount'], 0);
    expect(find.text('Need loading help?'), findsOneWidget);

    await tester.tap(find.byKey(const Key('booking_helper_switch')));
    await tester.pumpAndSettle();
    expect(estimateBodies.last['helperCount'], 1);
    expect(find.text('1 helper to load and unload'), findsOneWidget);
    // A switch: there is no way to ask for a second helper.
    expect(find.byKey(const Key('booking_helpers_plus')), findsNothing);

    await tester.tap(find.byKey(const Key('booking_helper_switch')));
    await tester.pumpAndSettle();
    expect(estimateBodies.last['helperCount'], 0);
  });

  testWidgets('Home: an order left half-way shows to continue, swipes away, and Home can start a path', (tester) async {
    final c = controllerAgainst();
    final link = BookingLink();
    var gen = 0;
    var resumed = 0;
    await tester.binding.setSurfaceSize(const Size(800, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: StatefulBuilder(
        builder: (context, setState) => Scaffold(
          body: Column(children: [
            Expanded(
              child: CustomerLandingScreen(
                controller: c,
                link: link,
                onStart: (s) => link.start(s),
                onResume: () => resumed++,
                onDiscard: () => setState(() => gen++),
                onOpenForMe: () {},
              ),
            ),
            Expanded(child: KeyedSubtree(key: ValueKey('gen_$gen'), child: CustomerBookingSheet(controller: c, link: link))),
          ]),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Continue your order'), findsNothing);
    expect(find.text('Services'), findsOneWidget);
    // Only the two services, as on the website.
    expect(find.byKey(const ValueKey('landing_house_shifting')), findsOneWidget);
    expect(find.byKey(const ValueKey('landing_outstation')), findsOneWidget);
    expect(find.byKey(const ValueKey('landing_book_later')), findsOneWidget, reason: 'Book later sits beside pickup and drop');
    for (final gone in ['landing_bike', 'landing_auto', 'landing_other_vehicles', 'landing_for_me']) {
      expect(find.byKey(ValueKey(gone)), findsNothing, reason: gone);
    }
    expect(find.byKey(const ValueKey('landing_orders')), findsNothing);

    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await tester.pumpAndSettle();
    expect(link.draft.value?.pickup, contains('Charminar'));
    expect(find.text('Continue your order'), findsOneWidget);
    await tester.tap(find.text('Continue your order'));
    expect(resumed, 1);

    await tester.drag(find.byKey(const ValueKey('paused_order')), const Offset(-600, 0));
    await tester.pumpAndSettle();
    expect(find.text('Continue your order'), findsNothing);
    expect(gen, 1);
    expect(link.draft.value, isNull);
    expect(find.text('Where should the driver collect the parcel?'), findsWidgets);

    // Outstation from Home opens the outstation booking.
    await tester.ensureVisible(find.byKey(const ValueKey('landing_outstation')));
    await tester.tap(find.byKey(const ValueKey('landing_outstation')));
    await tester.pumpAndSettle();
    expect(find.text('Continue your order'), findsOneWidget);
    link.dispose();
  });

  testWidgets('Other vehicles: the vehicle list comes first, and choosing one asks for pickup and drop', (tester) async {
    final link = BookingLink();
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.dark(),
      home: Scaffold(body: CustomerBookingSheet(controller: controllerAgainst(), link: link)),
    ));
    await tester.pumpAndSettle();
    expect(link.start(BookingStart.otherVehicles), isTrue);
    await tester.pumpAndSettle();
    expect(find.text('Choose a vehicle'), findsOneWidget);
    // Nothing is chosen for the customer.
    expect(tester.widget<VaayuButton>(find.byKey(const Key('booking_next'))).onPressed, isNull);

    await tester.tap(find.byKey(const ValueKey('vehicle_v_ace')));
    await tester.pumpAndSettle();
    expect(find.text('Where to?'), findsOneWidget);
    expect(find.byKey(const ValueKey('booking_quick_options')), findsNothing);
    expect(link.draft.value?.kind, contains('Ace'));

    await pick(tester, const ValueKey('pickup_address_row'), 'charminar');
    await pick(tester, const ValueKey('drop_address_row'), 'kukatpally');
    await next(tester);
    expect(find.text('Sender and receiver'), findsOneWidget);
    expect(estimateBodies.last['vehicleId'], 'v_ace');
    // Back to the list after the addresses: still no prices on it.
    await tester.tap(find.byKey(const Key('booking_back')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('booking_back')));
    await tester.pumpAndSettle();
    expect(find.text('Choose a vehicle'), findsOneWidget);
    expect(find.text('₹212'), findsNothing);
    link.dispose();
  });

  testWidgets('New-look Home: search card, vehicles and services start the right path; a paused order swipes away', (tester) async {
    final c = controllerAgainst();
    final link = BookingLink();
    final started = <BookingStart>[];
    var discarded = 0;
    var resumed = 0;
    var business = 0;
    await tester.binding.setSurfaceSize(const Size(420, 2000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(MaterialApp(
      theme: VaayuTheme.light(),
      home: CustomerHomeFresh(
        controller: c,
        link: link,
        name: 'Suraj Kumar',
        onStart: started.add,
        onResume: () => resumed++,
        onDiscard: () => discarded++,
        onOpenForMe: () {},
        onOpenBusiness: () => business++,
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('customer_home_fresh')), findsOneWidget);
    expect(find.byKey(const ValueKey('landing_map')), findsOneWidget);
    // Over the map: the Business pill.
    await tester.tap(find.byKey(const ValueKey('fresh_business')));
    expect(business, 1);
    // The sheet opens small so the map shows; drag it up to reach everything.
    await tester.drag(find.byKey(const ValueKey('fresh_sheet_handle')), const Offset(0, -1200));
    await tester.pumpAndSettle();
    expect(find.textContaining('Suraj'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('landing_drop')));
    await tester.tap(find.byKey(const ValueKey('landing_pickup')));
    await tester.tap(find.byKey(const ValueKey('landing_book_later')));
    await tester.tap(find.byKey(const ValueKey('fresh_vehicle_bike')));
    await tester.tap(find.byKey(const ValueKey('fresh_vehicle_auto')));
    await tester.tap(find.byKey(const ValueKey('landing_house_shifting')));
    await tester.tap(find.byKey(const ValueKey('landing_outstation')));
    expect(started, [BookingStart.drop, BookingStart.pickup, BookingStart.later, BookingStart.bike, BookingStart.auto, BookingStart.houseShifting, BookingStart.outstation]);
    expect(business, 1);

    link.draft.value = (pickup: 'Ameerpet, Hyderabad', drop: 'Kukatpally, Hyderabad', step: 'Choose vehicle', kind: null);
    await tester.pumpAndSettle();
    expect(find.text('Ameerpet → Kukatpally'), findsOneWidget);
    await tester.tap(find.text('Continue your order'));
    expect(resumed, 1);
    await tester.drag(find.byKey(const ValueKey('paused_order')), const Offset(-500, 0));
    await tester.pumpAndSettle();
    expect(discarded, 1);
    expect(link.draft.value, isNull);
    expect(find.text('Continue your order'), findsNothing);
  });

}

ResponseBody _json(int status, Map<String, dynamic> body) =>
    ResponseBody.fromString(jsonEncode(body), status, headers: {
      'content-type': ['application/json'],
    });

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) =>
      _handler(options);

  @override
  void close({bool force = false}) {}

}
