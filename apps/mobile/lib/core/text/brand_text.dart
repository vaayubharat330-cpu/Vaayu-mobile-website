/// The brand is spelled "Vaayu" in text people read. Names that were saved by the server before
/// that rule (for example "VAAYU Ace (Tata Ace 7ft)") are shown in the brand spelling.
String brandText(String text) => text.replaceAll('VAAYU', 'Vaayu');

String? brandTextOrNull(String? text) => text == null ? null : brandText(text);
