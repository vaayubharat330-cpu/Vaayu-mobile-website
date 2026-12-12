import 'package:flutter/material.dart' hide Text;
import 'package:url_launcher/url_launcher.dart';

import '../../../core/i18n/app_language.dart';
import '../../../core/i18n/tr_text.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/vaayu_theme.dart';

/// A training video Vaayu has published for partners.
class PartnerVideo {
  final String title;
  final String url;
  final String? duration;
  final String? language;
  const PartnerVideo({required this.title, required this.url, this.duration, this.language});

  factory PartnerVideo.fromJson(Map<String, dynamic> j) => PartnerVideo(
        title: '${j['title'] ?? ''}',
        url: '${j['url'] ?? ''}',
        duration: j['duration'] is String ? j['duration'] as String : null,
        language: j['language'] is String ? j['language'] as String : null,
      );
}

/// Reads GET /api/driver/videos. Empty until Vaayu publishes videos — none are made up.
Future<List<PartnerVideo>> loadPartnerVideos(ApiClient api) async {
  try {
    final r = await api.get('/api/driver/videos');
    final d = r.data;
    if (r.isSuccess && d is Map && d['videos'] is List) {
      return (d['videos'] as List).whereType<Map>().map((m) => PartnerVideo.fromJson(Map<String, dynamic>.from(m))).where((v) => v.title.isNotEmpty && v.url.startsWith('https://')).toList();
    }
  } catch (_) {}
  return const [];
}

class DriverVideosScreen extends StatefulWidget {
  final Future<List<PartnerVideo>> Function() load;
  const DriverVideosScreen({super.key, required this.load});

  @override
  State<DriverVideosScreen> createState() => _DriverVideosScreenState();
}

class _DriverVideosScreenState extends State<DriverVideosScreen> {
  List<PartnerVideo>? _videos;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final v = await widget.load();
    if (mounted) setState(() => _videos = v);
  }

  @override
  Widget build(BuildContext context) {
    final colors = VaayuTheme.colorsOf(context);
    final videos = _videos;
    return Scaffold(
      appBar: AppBar(title: Text(tr('Videos for you'))),
      body: videos == null
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(padding: const EdgeInsets.all(16), children: [
                if (videos.isEmpty)
                  Container(
                    key: const Key('videos_empty'),
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(color: colors.surface, borderRadius: BorderRadius.circular(16), border: Border.all(color: colors.border)),
                    child: Column(children: [
                      Icon(Icons.video_library_outlined, size: 44, color: colors.textSecondary),
                      const SizedBox(height: 8),
                      Text(tr('No videos yet'), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: colors.textPrimary)),
                      const SizedBox(height: 6),
                      Text(tr('Short how-to videos from Vaayu will appear here: taking orders, delivery codes, payouts and staying safe.'),
                          textAlign: TextAlign.center, style: TextStyle(color: colors.textSecondary, height: 1.4)),
                    ]),
                  )
                else
                  for (var i = 0; i < videos.length; i++)
                    Card(
                      key: ValueKey('video_$i'),
                      child: ListTile(
                        leading: const Icon(Icons.play_circle_fill, size: 36, color: Color(0xFFFE8006)),
                        title: Text(videos[i].title, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: videos[i].duration == null ? null : Text(videos[i].duration!),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => launchUrl(Uri.parse(videos[i].url), mode: LaunchMode.externalApplication),
                      ),
                    ),
              ]),
            ),
    );
  }
}
