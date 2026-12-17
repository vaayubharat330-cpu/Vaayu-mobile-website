/// Google map style used when the app is in dark mode (navy-toned, low glare).
const String kDarkMapStyle = '''
[
 {"elementType":"geometry","stylers":[{"color":"#151a20"}]},
 {"elementType":"labels.text.fill","stylers":[{"color":"#b0b5bb"}]},
 {"elementType":"labels.text.stroke","stylers":[{"color":"#151a20"}]},
 {"featureType":"administrative","elementType":"geometry","stylers":[{"color":"#343a43"}]},
 {"featureType":"poi","elementType":"geometry","stylers":[{"color":"#1c222a"}]},
 {"featureType":"poi","elementType":"labels.text.fill","stylers":[{"color":"#90969e"}]},
 {"featureType":"poi.park","elementType":"geometry","stylers":[{"color":"#1d2923"}]},
 {"featureType":"road","elementType":"geometry","stylers":[{"color":"#2c323b"}]},
 {"featureType":"road","elementType":"geometry.stroke","stylers":[{"color":"#151a20"}]},
 {"featureType":"road.highway","elementType":"geometry","stylers":[{"color":"#464d59"}]},
 {"featureType":"road.highway","elementType":"labels.text.fill","stylers":[{"color":"#dadde1"}]},
 {"featureType":"transit","elementType":"geometry","stylers":[{"color":"#1c222a"}]},
 {"featureType":"water","elementType":"geometry","stylers":[{"color":"#0c1115"}]},
 {"featureType":"water","elementType":"labels.text.fill","stylers":[{"color":"#666d77"}]}
]
''';
