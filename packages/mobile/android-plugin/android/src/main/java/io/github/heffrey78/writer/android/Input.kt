package io.github.heffrey78.writer.android

/*
 * Which microphone dictation hears through on the phone (#261): the one the writer chose in
 * dictation's settings, if it's connected; else a headset, Bluetooth first, as a writer wearing one
 * means to be heard through it; else the phone's own. Plain values, so it's tested on the JVM
 * (InputTest) without Android's AudioManager.
 */

enum class InputKind { PHONE, BLUETOOTH, WIRED }

data class Input(val id: Int, val name: String, val kind: InputKind, val address: String = "")

/** The input to hear through: `chosen` (an input's id) if it's there, else a headset, else none (Android's default, the phone's). */
fun chooseInput(inputs: List<Input>, chosen: Int?): Input? =
    inputs.firstOrNull { it.id == chosen }
        ?: inputs.firstOrNull { it.kind == InputKind.BLUETOOTH }
        ?: inputs.firstOrNull { it.kind == InputKind.WIRED }

/** What an audio focus change means for dictation: a call or another recorder took the microphone, or gave it back. */
enum class FocusChange { INTERRUPTED, RESUMED, NONE }

// AudioManager's values, so this is tested without Android.
const val AUDIOFOCUS_GAIN = 1
const val AUDIOFOCUS_LOSS = -1
const val AUDIOFOCUS_LOSS_TRANSIENT = -2
const val AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK = -3

fun focusChange(change: Int): FocusChange = when (change) {
    AUDIOFOCUS_LOSS, AUDIOFOCUS_LOSS_TRANSIENT -> FocusChange.INTERRUPTED
    AUDIOFOCUS_GAIN -> FocusChange.RESUMED
    // A notification's sound, say: ducking is nothing to dictation, which goes on hearing.
    else -> FocusChange.NONE
}
