/// The three vehicle looks on a map: bike, auto, truck. Artwork lives in assets/brand/vehicles
/// (bike_light.png, bike_dark.png, ...). Placeholder drawings for now; replace the files to change the look.
enum VehicleKind {
  bike,
  auto,
  truck;

  /// From a vehicle id (v_2w, v_3w, v_mini_3w, v_ace, v_14ft ...) or a vehicle name. Anything that is not a bike or auto is a truck.
  static VehicleKind fromId(String? idOrName) {
    final v = (idOrName ?? '').toLowerCase();
    if (RegExp(r'(^|[^a-z0-9])(v_)?2w|bike|scooter|two.?wheel').hasMatch(v)) return VehicleKind.bike;
    if (RegExp(r'3w|auto|rickshaw|three.?wheel').hasMatch(v)) return VehicleKind.auto;
    return VehicleKind.truck;
  }

  /// Picture width to height (the artwork is 48 x 64, front at the top).
  static const double aspect = 48 / 64;

  String asset(bool dark) => 'assets/brand/vehicles/${name}_${dark ? 'dark' : 'light'}.png';
}
