import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:vaayu_mobile/core/network/api_client.dart';
import 'package:vaayu_mobile/core/network/idempotency_manager.dart';
import 'package:vaayu_mobile/core/security/secure_storage_service.dart';
import 'package:vaayu_mobile/core/session/session_manager.dart';
import 'package:vaayu_mobile/domain/telemetry/driver_location_sender.dart';
import 'package:vaayu_mobile/domain/telemetry/telemetry_publisher.dart';

class _FakeGps implements GpsSource {
  LocationAccess access;
  final controller = StreamController<GpsFix>.broadcast();
  _FakeGps(this.access);
  @override
  Future<LocationAccess> ensureAccess() async => access;
  @override
  Stream<GpsFix> positions() => controller.stream;
}

/// On duty, the phone's real GPS position goes to the same endpoint the web driver page uses.
void main() {
  late List<RequestOptions> requests;

  TelemetryPublisher publisher() {
    final dio = Dio();
    dio.httpClientAdapter = _Adapter((o) async {
      requests.add(o);
      return ResponseBody.fromString(jsonEncode({'success': true}), 200, headers: {
        'content-type': ['application/json'],
      });
    });
    return TelemetryPublisher(
      apiClient: ApiClient(
        baseUrl: 'http://test.local',
        tokenProvider: SessionManager(storage: InMemorySecureStorageService()),
        idempotencyManager: IdempotencyManager(),
        dio: dio,
      ),
      minThrottleInterval: Duration.zero,
    );
  }

  setUp(() => requests = []);

  test('reporting pace follows the distance to the next stop', () {
    final sender = DriverLocationSender(publisher: publisher(), gps: _FakeGps(LocationAccess.granted));
    expect(sender.paceFor(null), const Duration(seconds: 15));
    expect(sender.paceFor(3000), const Duration(seconds: 15));
    expect(sender.paceFor(2000), const Duration(seconds: 10));
    expect(sender.paceFor(700), const Duration(seconds: 5));
    expect(sender.paceFor(800), const Duration(seconds: 5), reason: 'stays near until clearly past 850 m');
    expect(sender.paceFor(900), const Duration(seconds: 10));
    expect(sender.paceFor(2400), const Duration(seconds: 10));
    expect(sender.paceFor(2600), const Duration(seconds: 15));
    expect(sender.paceFor(2400), const Duration(seconds: 15), reason: 'stays far until below 2.3 km');
    expect(sender.paceFor(2200), const Duration(seconds: 10));
  });

  test('sends the GPS position to /api/telemetry/ping and keeps sending while on duty', () async {
    final gps = _FakeGps(LocationAccess.granted);
    final sender = DriverLocationSender(publisher: publisher(), gps: gps, interval: const Duration(milliseconds: 30));
    await sender.start('usr_drv_1');
    gps.controller.add(const GpsFix(17.4435, 78.3772, speed: 10, accuracy: 5));
    await Future<void>.delayed(const Duration(milliseconds: 400));

    expect(requests, isNotEmpty);
    expect(requests.every((r) => r.path.endsWith('/api/telemetry/ping')), isTrue);
    final body = Map<String, dynamic>.from(requests.first.data as Map);
    expect(body['driver_id'], 'usr_drv_1');
    expect(body['lat'], 17.4435);
    expect(body['lng'], 78.3772);
    expect(body['status'], 'ONLINE');
    expect(body['speed'], closeTo(36, 0.01));
    expect(requests.length, greaterThan(1), reason: 'keeps sending without movement so the server sees the driver as live');
    expect(sender.status.value, 'Sharing your location');

    await sender.stop();
    // A ping already on its way when stop() ran may still land; after that nothing more is sent.
    await Future<void>.delayed(const Duration(milliseconds: 50));
    final after = requests.length;
    await Future<void>.delayed(const Duration(milliseconds: 150));
    expect(requests.length, after, reason: 'no pings after the driver goes off duty');
  });

  test('without location permission nothing is sent and the driver is told why', () async {
    final sender = DriverLocationSender(publisher: publisher(), gps: _FakeGps(LocationAccess.denied));
    await sender.start('usr_drv_1');
    expect(sender.isRunning, isFalse);
    expect(sender.status.value, contains('Allow location'));
    expect(requests, isEmpty);
  });

  test('on Android the duty location runs as a foreground service so it survives the maps app', () {
    final android = dutyLocationSettings(TargetPlatform.android);
    expect(android, isA<AndroidSettings>());
    final config = (android as AndroidSettings).foregroundNotificationConfig;
    expect(config, isNotNull);
    expect(config!.setOngoing, isTrue);
    expect(dutyLocationSettings(TargetPlatform.iOS), isNot(isA<AndroidSettings>()));
  });
}

class _Adapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(RequestOptions options) _handler;
  _Adapter(this._handler);
  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<dynamic>? requestStream, Future<void>? cancelFuture) => _handler(options);
  @override
  void close({bool force = false}) {}
}
