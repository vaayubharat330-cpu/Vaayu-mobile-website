import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/customer/customer_models.dart';

void main() {
  test('estimate carries unavailable vehicles, outstation flag and an unpaid fee', () {
    final r = FareEstimateResult.fromJson({
      'success': true,
      'distanceKm': 98.4,
      'isOutstation': true,
      'previousCancellationFee': 45,
      'estimates': [
        {'vehicleId': 'v_2w', 'totalFare': 900, 'serviceable': false, 'unavailableReason': 'VAAYU Express (2W) can carry goods up to 35 km.'},
        {'vehicleId': 'v_3w', 'totalFare': 1200, 'serviceable': false, 'unavailableReason': 'runs only inside Hyderabad'},
        {'vehicleId': 'v_ace', 'totalFare': 3100, 'serviceable': true},
      ],
      'selectedEstimate': {'vehicleId': 'v_ace', 'totalFare': 3100, 'fareBreakdown': {'outstationCharge': 980}},
    });
    expect(r.isOutstation, isTrue);
    expect(r.previousCancellationFee, 45);
    expect(r.unavailable.keys, containsAll(['v_2w', 'v_3w']));
    expect(r.unavailable.containsKey('v_ace'), isFalse);
    expect(r.unavailable['v_3w'], contains('only inside Hyderabad'));
  });
}
