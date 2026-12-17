package io.github.heffrey78.writer.android

import androidx.core.content.FileProvider

/**
 * What Writer hands other apps of its pictures (#371): a picture copied or saved, from the app's cache.
 * A class of its own: the app's manifest declares FileProvider itself, for Tauri's own files, and two
 * providers of one class won't merge.
 */
class PictureProvider : FileProvider()
