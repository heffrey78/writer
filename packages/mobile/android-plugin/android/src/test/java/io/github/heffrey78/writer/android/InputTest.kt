package io.github.heffrey78.writer.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class InputTest {
    private val phone = Input(1, "Phone", InputKind.PHONE)
    private val wired = Input(2, "USB-C headset", InputKind.WIRED)
    private val buds = Input(3, "Pixel Buds Pro", InputKind.BLUETOOTH, "AA:BB")

    @Test
    fun aHeadsetIsHeardThroughUnlessThePhonesIsChosen() {
        assertEquals(buds, chooseInput(listOf(phone, wired, buds), null))
        assertEquals(wired, chooseInput(listOf(phone, wired), null))
        assertEquals(phone, chooseInput(listOf(phone, wired, buds), 1))
        assertEquals(wired, chooseInput(listOf(phone, wired, buds), 2))
    }

    @Test
    fun aChoiceNotConnectedFallsBackAsIfNoneWereChosen() {
        assertEquals(buds, chooseInput(listOf(phone, buds), 9))
        assertNull(chooseInput(listOf(phone), 9))
        assertNull(chooseInput(emptyList(), null))
    }

    @Test
    fun aCallInterruptsAndItsEndResumesButADuckDoesNeither() {
        assertEquals(FocusChange.INTERRUPTED, focusChange(AUDIOFOCUS_LOSS_TRANSIENT))
        assertEquals(FocusChange.INTERRUPTED, focusChange(AUDIOFOCUS_LOSS))
        assertEquals(FocusChange.RESUMED, focusChange(AUDIOFOCUS_GAIN))
        assertEquals(FocusChange.NONE, focusChange(AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK))
    }
}
