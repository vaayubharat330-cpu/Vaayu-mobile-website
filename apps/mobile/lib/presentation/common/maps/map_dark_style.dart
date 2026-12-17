/// Google map style used when the app is in dark mode (navy-toned, low glare).
const String kDarkMapStyle = '''
[
 {"elementType":"geometry","stylers":[{"color":"#0e1b2e"}]},
 {"elementType":"labels.text.fill","stylers":[{"color":"#a9b6c9"}]},
 {"elementType":"labels.text.stroke","stylers":[{"color":"#0e1b2e"}]},
 {"featureType":"administrative","elementType":"geometry","stylers":[{"color":"#2a3b55"}]},
 {"featureType":"poi","elementType":"geometry","stylers":[{"color":"#13233b"}]},
 {"featureType":"poi","elementType":"labels.text.fill","stylers":[{"color":"#8797ae"}]},
 {"featureType":"poi.park","elementType":"geometry","stylers":[{"color":"#10301f"}]},
 {"featureType":"road","elementType":"geometry","stylers":[{"color":"#22344e"}]},
 {"featureType":"road","elementType":"geometry.stroke","stylers":[{"color":"#0e1b2e"}]},
 {"featureType":"road.highway","elementType":"geometry","stylers":[{"color":"#3a4f70"}]},
 {"featureType":"road.highway","elementType":"labels.text.fill","stylers":[{"color":"#d6deea"}]},
 {"featureType":"transit","elementType":"geometry","stylers":[{"color":"#13233b"}]},
 {"featureType":"water","elementType":"geometry","stylers":[{"color":"#06121f"}]},
 {"featureType":"water","elementType":"labels.text.fill","stylers":[{"color":"#5a6f8c"}]}
]
''';
