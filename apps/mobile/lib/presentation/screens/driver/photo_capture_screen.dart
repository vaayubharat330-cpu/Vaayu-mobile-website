import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart' hide Text;
import '../../../core/i18n/tr_text.dart';
import 'package:image/image.dart' as img;

/// Takes one photo with the device camera and returns it as a compressed JPEG data URI
/// (under [maxBytes]), or null if the person backs out.
class PhotoCaptureScreen extends StatefulWidget {
  final String title;
  final bool selfie;
  final int maxBytes;

  const PhotoCaptureScreen({super.key, required this.title, this.selfie = false, this.maxBytes = 650 * 1024});

  static Future<String?> open(BuildContext context, {required String title, bool selfie = false}) =>
      Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => PhotoCaptureScreen(title: title, selfie: selfie)));

  @override
  State<PhotoCaptureScreen> createState() => _PhotoCaptureScreenState();
}

class _PhotoCaptureScreenState extends State<PhotoCaptureScreen> {
  CameraController? _camera;
  String? _error;
  bool _busy = false;
  XFile? _shot;

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    _camera?.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) throw StateError('No camera is available on this device.');
      final wanted = widget.selfie ? CameraLensDirection.front : CameraLensDirection.back;
      final chosen = cameras.firstWhere((c) => c.lensDirection == wanted, orElse: () => cameras.first);
      final controller = CameraController(chosen, ResolutionPreset.high, enableAudio: false, imageFormatGroup: ImageFormatGroup.jpeg);
      await controller.initialize();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      setState(() => _camera = controller);
    } catch (e) {
      if (mounted) setState(() => _error = 'The camera could not be started. Allow camera access for Vaayu Partner and try again.');
    }
  }

  Future<void> _take() async {
    final camera = _camera;
    if (camera == null || _busy) return;
    setState(() => _busy = true);
    try {
      final file = await camera.takePicture();
      if (mounted) setState(() => _shot = file);
    } catch (_) {
      if (mounted) setState(() => _error = 'The photo could not be taken. Try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _use() async {
    final shot = _shot;
    if (shot == null) return;
    setState(() => _busy = true);
    try {
      final uri = await compressToDataUri(await File(shot.path).readAsBytes(), maxBytes: widget.maxBytes);
      if (mounted) Navigator.of(context).pop(uri);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e is StateError ? e.message : 'The photo could not be prepared. Retake it.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final camera = _camera;
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: _error != null
                  ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(_error!, textAlign: TextAlign.center)))
                  : _shot != null
                      ? Image.file(File(_shot!.path), fit: BoxFit.contain)
                      : camera == null
                          ? const Center(child: CircularProgressIndicator())
                          : Center(child: CameraPreview(camera)),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: _shot == null
                  ? FilledButton.icon(
                      key: const Key('photo_take'),
                      onPressed: camera == null || _busy ? null : _take,
                      icon: const Icon(Icons.camera_alt),
                      label: const Text('Take photo'),
                    )
                  : Row(children: [
                      Expanded(
                        child: OutlinedButton(
                          key: const Key('photo_retake'),
                          onPressed: _busy ? null : () => setState(() => _shot = null),
                          child: const Text('Retake'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: FilledButton(
                          key: const Key('photo_use'),
                          onPressed: _busy ? null : _use,
                          child: const Text('Use this photo'),
                        ),
                      ),
                    ]),
            ),
          ],
        ),
      ),
    );
  }
}

/// Resizes to at most 1600 px wide and lowers JPEG quality until the photo fits [maxBytes].
Future<String> compressToDataUri(List<int> source, {int maxBytes = 650 * 1024}) async {
  final decoded = img.decodeImage(Uint8List.fromList(source));
  if (decoded == null) throw StateError('The photo could not be read. Retake it.');
  final oriented = img.bakeOrientation(decoded);
  final resized = oriented.width > 1600 ? img.copyResize(oriented, width: 1600) : oriented;
  var quality = 80;
  var bytes = img.encodeJpg(resized, quality: quality);
  while (bytes.length > maxBytes && quality > 40) {
    quality -= 8;
    bytes = img.encodeJpg(resized, quality: quality);
  }
  if (bytes.length > maxBytes) throw StateError('The photo is too large. Move a little further away and retake it.');
  return 'data:image/jpeg;base64,${base64Encode(bytes)}';
}
