//! A dictation not yet placed (D25, #254), as the page keeps it: `dictations/<id>.md` in the app's
//! config folder, front matter with `created` and `words`, then the text. While Android's page is
//! asleep in the background, the app keeps listening and adds each settled phrase here itself (#262),
//! as the page's editor would have: the same file, written whole and put in place, so a phone killed
//! mid-write keeps the file as it was.

use std::fs;
use std::io;
use std::path::Path;

/// The file `content` with `phrase` added to its text, as the editor adds a settled phrase: spaced
/// after the words before it, its first letter capital after a sentence's end or a paragraph's start;
/// "new paragraph" said alone starts one. Its words counted again in the front matter.
pub fn with_phrase(content: &str, phrase: &str) -> String {
    let (front, body) = split(content);
    let phrase = phrase.trim();
    let paragraph = phrase.trim_end_matches(['.', '!', '?']).eq_ignore_ascii_case("new paragraph");
    let mut text = body.trim_end().to_string();
    if paragraph {
        if !text.is_empty() {
            text.push_str("\n\n");
        }
    } else if !phrase.is_empty() {
        let fresh = text.is_empty() || body.ends_with("\n\n");
        let after_sentence = fresh || text.ends_with(['.', '!', '?', '…']);
        if fresh {
            text = body.to_string();
        } else {
            text.push(' ');
        }
        text.push_str(&if after_sentence { capital(phrase) } else { phrase.to_string() });
    }
    let words = text.split_whitespace().count();
    let created = front.lines().find_map(|l| l.strip_prefix("created:")).map(str::trim).unwrap_or("");
    format!("---\ncreated: {created}\nwords: {words}\n---\n{text}")
}

/// Add `phrase` to the dictation at `path`, written whole and put in place.
pub fn add_phrase(path: &Path, phrase: &str) -> io::Result<()> {
    let content = fs::read_to_string(path)?;
    let next = with_phrase(&content, phrase);
    let partial = path.with_extension("md.partial");
    fs::write(&partial, next)?;
    fs::rename(&partial, path)
}

/// The dictation's file with `text` as all its text: begun at `created` unless the file says when.
pub fn with_text(content: Option<&str>, created: &str, text: &str) -> String {
    let created = content.and_then(|c| split(c).0.lines().find_map(|l| l.strip_prefix("created:")).map(str::trim).map(str::to_string)).unwrap_or_else(|| created.to_string());
    format!("---\ncreated: {created}\nwords: {}\n---\n{text}", text.split_whitespace().count())
}

/// Write the dictation at `path` with `text` as its text, whole, then put in place: the page's
/// words, as it hands the dictation over to the app on going to the background.
pub fn write_text(path: &Path, created: &str, text: &str) -> io::Result<()> {
    let content = fs::read_to_string(path).ok();
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let partial = path.with_extension("md.partial");
    fs::write(&partial, with_text(content.as_deref(), created, text))?;
    fs::rename(&partial, path)
}

/// The front matter (or "") and the text after it.
fn split(content: &str) -> (&str, &str) {
    if let Some(rest) = content.strip_prefix("---\n") {
        if let Some(end) = rest.find("\n---\n") {
            return (&rest[..end], &rest[end + 5..]);
        }
    }
    ("", content)
}

fn capital(phrase: &str) -> String {
    let mut chars = phrase.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = "---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 4\n---\n";

    #[test]
    fn a_phrase_goes_after_the_words_spaced_and_counted() {
        let out = with_phrase(&format!("{HEAD}The ford floods in"), "spring.");
        assert_eq!(out, "---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 5\n---\nThe ford floods in spring.");
        let out = with_phrase(&out, "nobody crosses before May.");
        assert!(out.ends_with("in spring. Nobody crosses before May."), "{out}");
        assert!(out.contains("words: 9\n"));
    }

    #[test]
    fn new_paragraph_said_alone_starts_one_and_the_next_phrase_begins_it() {
        let out = with_phrase(&format!("{HEAD}One."), "new paragraph");
        let out = with_phrase(&out, "two.");
        assert!(out.ends_with("---\nOne.\n\nTwo."), "{out}");
    }

    #[test]
    fn the_first_phrase_of_an_empty_dictation_and_the_date_kept() {
        let out = with_phrase("---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 0\n---\n", "herons, again.");
        assert_eq!(out, "---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 2\n---\nHerons, again.");
    }

    #[test]
    fn handed_over_the_pages_text_kept_with_the_date_the_file_has() {
        assert_eq!(with_text(Some(&format!("{HEAD}Old.")), "2030-01-01T00:00:00.000Z", "One two three."), "---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 3\n---\nOne two three.");
        assert_eq!(with_text(None, "2026-11-30T08:00:00.000Z", ""), "---\ncreated: 2026-11-30T08:00:00.000Z\nwords: 0\n---\n");
    }

    #[test]
    fn added_to_the_file_whole() {
        let dir = std::env::temp_dir().join(format!("writer-kept-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("d1.md");
        fs::write(&file, format!("{HEAD}Gulls wheeled.")).unwrap();
        add_phrase(&file, "the tide turned.").unwrap();
        assert!(fs::read_to_string(&file).unwrap().ends_with("Gulls wheeled. The tide turned."));
        assert!(!dir.join("d1.md.partial").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
