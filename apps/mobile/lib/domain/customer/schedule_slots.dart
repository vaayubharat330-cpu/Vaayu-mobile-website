/// Time slots for booking a delivery for later. Mirrors the server's rules (Hyderabad time, IST):
/// a slot must start at least 45 minutes from now and at most 7 days ahead.
library schedule_slots;

const List<String> scheduleSlots = [
  '09:00 AM - 10:00 AM', '10:00 AM - 11:00 AM', '11:00 AM - 12:00 PM', '12:00 PM - 01:00 PM',
  '01:00 PM - 02:00 PM', '02:00 PM - 03:00 PM', '03:00 PM - 04:00 PM', '04:00 PM - 05:00 PM',
  '05:00 PM - 06:00 PM', '06:00 PM - 07:00 PM', '07:00 PM - 08:00 PM', '08:00 PM - 09:00 PM',
];

const int scheduleMinNoticeMinutes = 45;
const int scheduleMaxDaysAhead = 7;
const Duration _ist = Duration(hours: 5, minutes: 30);

/// The date `daysAhead` days from today in Hyderabad, as YYYY-MM-DD.
String istDateString(int daysAhead, {DateTime? now}) {
  final t = (now ?? DateTime.now()).toUtc().add(_ist).add(Duration(days: daysAhead));
  String two(int n) => n.toString().padLeft(2, '0');
  return '${t.year.toString().padLeft(4, '0')}-${two(t.month)}-${two(t.day)}';
}

/// When a slot starts, as a UTC moment. Null when the date or slot text is not valid.
DateTime? slotStart(String date, String slot) {
  final d = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(date);
  final m = RegExp(r'^(\d{1,2}):(\d{2})\s*(AM|PM)', caseSensitive: false).firstMatch(slot);
  if (d == null || m == null) return null;
  var h = int.parse(m.group(1)!) % 12;
  if (m.group(3)!.toUpperCase() == 'PM') h += 12;
  return DateTime.utc(int.parse(d.group(1)!), int.parse(d.group(2)!), int.parse(d.group(3)!), h, int.parse(m.group(2)!)).subtract(_ist);
}

bool isSlotBookable(String date, String slot, {DateTime? now}) {
  final start = slotStart(date, slot);
  if (start == null) return false;
  final t = (now ?? DateTime.now()).toUtc();
  return !start.isBefore(t.add(const Duration(minutes: scheduleMinNoticeMinutes))) && !start.isAfter(t.add(const Duration(days: scheduleMaxDaysAhead)));
}

List<String> bookableSlots(String date, {DateTime? now}) => [for (final s in scheduleSlots) if (isSlotBookable(date, s, now: now)) s];

/// Dates (today and the days after) that still have a bookable slot.
List<String> bookableDates({DateTime? now}) => [
      for (var i = 0; i <= scheduleMaxDaysAhead; i++)
        if (bookableSlots(istDateString(i, now: now), now: now).isNotEmpty) istDateString(i, now: now)
    ];
