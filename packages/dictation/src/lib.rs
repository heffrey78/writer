//! Writer's speech crate (D17 #77, from the spike #78; requirements #71–#76).
//!
//! Dictation hears on the device: 16 kHz samples in, the phrase being heard and each settled phrase
//! out, the two things the page shows and writes (DEVELOPER.md, *Dictation*). The shells use it:
//! the desktop's (#83, with the `mic` feature) and Android's (#86, with `shared`). Audio is held in
//! memory only for the phrase being heard; nothing here writes to disk but `model::install` and `kept`, which keeps words, never audio.
//!
//! - `kept`: a dictation not yet placed, on disk (D25), added to while the page sleeps (#262).
//! - `model`: the files, where they come from, and whether the ones on disk are whole.
//! - `Listener`: hearing samples, from a clip or a microphone.
//! - `mic::Dictation` (feature `mic`): the microphone, heard on a thread of its own.
//! - `download` (feature `download`): the model's state in the host's folder, and its download.

pub mod kept;
pub mod model;
mod listener;
#[cfg(feature = "mic")]
pub mod mic;
#[cfg(feature = "download")]
pub mod download;

pub use listener::{Error, Event, Listener, Options, RATE};
