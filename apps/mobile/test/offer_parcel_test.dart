import 'package:flutter_test/flutter_test.dart';
import 'package:vaayu_mobile/domain/driver/driver_models.dart';

void main() {
  test('the offer tells the driver what he is carrying', () {
    final offer = DriverOffer.fromJson({
      'orderId': 'ORD-1', 'pickupLat': 17.43, 'pickupLng': 78.38, 'dropLat': 17.44, 'dropLng': 78.37,
      'estimatedEarnings': 231.09, 'distanceKm': 2.7, 'offerExpiresInMs': 30000,
      'goodsCategory': 'Electronics', 'goodsWeightKg': 100, 'isFragile': true,
    });
    expect(offer.parcelSummary, 'Electronics, up to 100 kg, fragile');
  });

  test('no parcel line when the order says nothing about the goods', () {
    final offer = DriverOffer.fromJson({'orderId': 'ORD-2', 'offerExpiresInMs': 30000});
    expect(offer.parcelSummary, isNull);
  });

  test('the offer says when the customer declared no prohibited items', () {
    expect(DriverOffer.fromJson({'orderId': 'ORD-3', 'offerExpiresInMs': 30000, 'goodsDeclared': true}).goodsDeclared, isTrue);
    expect(DriverOffer.fromJson({'orderId': 'ORD-4', 'offerExpiresInMs': 30000}).goodsDeclared, isFalse);
  });
}
