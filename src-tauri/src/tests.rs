use super::attachments::{
    attachment_preview, attachment_rendering, run_attachment_io_with_timeout, LIGHTBOX_TIER,
    THUMBNAIL_TIER,
};
use super::*;
use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
};

#[tokio::test]
async fn workspace_init_and_load_creates_expected_layout() {
    let root = test_workspace("init_and_load");
    let path = root.to_string_lossy().to_string();

    init_workspace(path.clone()).expect("workspace initializes");
    let files = load_workspace(path).await.expect("workspace loads");

    assert!(root.join(".workspace/settings.json").exists());
    assert!(root.join(".workspace/members.json").exists());
    assert!(root.join("boards").exists());
    assert!(root.join("cards").exists());
    assert!(files.settings.contains("schemaVersion"));
    assert!(files.members.contains("\"members\""));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn card_write_returns_disk_content_on_version_mismatch() {
    let root = test_workspace("conflict_detect");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let original = card_markdown("card_test", "2026-06-27T00:00:00.000Z", "Original");
    write_card_file(path.clone(), "card_test.md".to_string(), original, None).expect("card writes");

    // A well-behaved update: the expected version still matches disk, so it lands.
    let changed = card_markdown("card_test", "2026-06-27T01:00:00.000Z", "Changed elsewhere");
    let ok = write_card_file(
        path.clone(),
        "card_test.md".to_string(),
        changed,
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("second card write succeeds");
    assert!(!ok.conflict);
    assert!(ok.current_content.is_none());

    // A stale write: disk moved on to T1, so the write is refused and the current
    // disk content is returned for the caller to three-way-merge. No copy is
    // written here — the frontend decides whether a merge or a copy is needed.
    let conflict = card_markdown("card_test", "2026-06-27T02:00:00.000Z", "User edit");
    let result = write_card_file(
        path.clone(),
        "card_test.md".to_string(),
        conflict,
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("conflict card writes");

    assert!(result.conflict);
    assert_eq!(result.relative_path, "cards/card_test.md");
    let disk = result.current_content.expect("disk content returned");
    assert!(disk.contains("Changed elsewhere"));
    assert!(disk.contains("2026-06-27T01:00:00.000Z"));

    let (card_files, warnings) = read_text_dir(&root.join("cards"), "md").expect("cards load");
    assert_eq!(card_files.len(), 1, "no conflict copy is written by the CAS itself");
    assert!(warnings.is_empty());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn missing_file_with_expected_version_reports_remote_delete() {
    let root = test_workspace("remote_delete");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let original = card_markdown("card_gone", "2026-06-27T00:00:00.000Z", "Original");
    write_card_file(path.clone(), "card_gone.md".to_string(), original, None).expect("card writes");
    fs::remove_file(root.join("cards/card_gone.md")).expect("card removed elsewhere");

    let result = write_card_file(
        path,
        "card_gone.md".to_string(),
        card_markdown("card_gone", "2026-06-27T02:00:00.000Z", "Local edit"),
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("write reports conflict");

    assert!(result.conflict);
    assert!(
        result.current_content.is_none(),
        "a remote delete is a conflict with no disk content"
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn json_entity_write_detects_version_mismatch() {
    let root = test_workspace("json_conflict");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let board = |updated: &str| {
        format!(
            "{{\n  \"schemaVersion\": 1,\n  \"id\": \"board_main\",\n  \"name\": \"Launch\",\n  \"lists\": [],\n  \"createdAt\": \"2026-06-27T00:00:00.000Z\",\n  \"updatedAt\": \"{updated}\"\n}}\n"
        )
    };

    write_board_file(path.clone(), "board_main.json".to_string(), board("2026-06-27T00:00:00.000Z"), None)
        .expect("board writes");

    let stale = write_board_file(
        path.clone(),
        "board_main.json".to_string(),
        board("2026-06-27T02:00:00.000Z"),
        Some("wrong-version".to_string()),
    )
    .expect("stale board write returns a conflict");
    assert!(stale.conflict);
    assert!(stale
        .current_content
        .expect("disk board returned")
        .contains("2026-06-27T00:00:00.000Z"));

    let ok = write_board_file(
        path,
        "board_main.json".to_string(),
        board("2026-06-27T03:00:00.000Z"),
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("matching board write lands");
    assert!(!ok.conflict);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn conflict_copies_are_preserved_with_distinct_names() {
    let root = test_workspace("conflict_copies");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    write_card_file(
        path.clone(),
        "card_test.md".to_string(),
        card_markdown("card_test", "2026-06-27T00:00:00.000Z", "Original"),
        None,
    )
    .expect("card writes");

    // Card conflict copies live beside the card so they surface as a recoverable
    // duplicate on the board.
    let first = write_conflict_copy(
        path.clone(),
        "cards".to_string(),
        "card_test.md".to_string(),
        card_markdown("card_test", "2026-06-27T02:00:00.000Z", "User edit 1"),
    )
    .expect("first copy writes");
    let second = write_conflict_copy(
        path.clone(),
        "cards".to_string(),
        "card_test.md".to_string(),
        card_markdown("card_test", "2026-06-27T03:00:00.000Z", "User edit 2"),
    )
    .expect("second copy writes");
    assert_ne!(first, second);
    assert!(first.starts_with("cards/card_test_conflict_"));

    let (card_files, _) = read_text_dir(&root.join("cards"), "md").expect("cards load");
    assert_eq!(card_files.len(), 3, "original card plus two conflict copies");

    // Non-card entities keep their copies in .workspace/conflicts so they never
    // masquerade as real boards/settings.
    let board_copy = write_conflict_copy(
        path.clone(),
        ".workspace/conflicts".to_string(),
        "board_main.json".to_string(),
        "{\"id\":\"board_main\"}".to_string(),
    )
    .expect("board copy writes");
    assert!(board_copy.starts_with(".workspace/conflicts/board_main_conflict_"));
    assert!(root.join(&board_copy).exists());

    // Unknown destinations are refused.
    let bad = write_conflict_copy(
        path,
        "boards".to_string(),
        "board_main.json".to_string(),
        "{}".to_string(),
    )
    .expect_err("unsupported conflict directory rejected");
    assert!(bad.contains("Unsupported conflict directory"));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn card_delete_refuses_on_version_mismatch_and_preserves_copy() {
    let root = test_workspace("delete_conflict_card");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    // The card exists on disk with an attachment; another device has since bumped
    // its version past what we last loaded.
    let disk = card_markdown("card_del", "2026-06-27T05:00:00.000Z", "Edited elsewhere");
    write_card_file(path.clone(), "card_del.md".to_string(), disk, None).expect("card writes");
    let source = root.join("att.txt");
    fs::write(&source, b"keep me").expect("source writes");
    add_attachment(
        path.clone(),
        "card_del".to_string(),
        "att_1-att.txt".to_string(),
        source.to_string_lossy().to_string(),
    )
    .expect("attachment copies");

    // We think the card is still at the old version, so the delete is refused.
    let result = delete_card_file(
        path.clone(),
        "card_del.md".to_string(),
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("delete returns");

    assert!(result.conflict, "stale delete is refused");
    let copy = result.copy_path.expect("a conflict copy is preserved");
    assert!(copy.starts_with(".workspace/conflicts/card_del_conflict_"));
    assert!(root.join(&copy).exists(), "the preserved copy is on disk");
    assert!(
        root.join("cards/card_del.md").exists(),
        "the card is not deleted"
    );
    assert!(
        root.join("attachments/card_del").exists(),
        "attachments survive a refused delete"
    );
    // The preserved copy holds the current (other device's) content.
    assert!(fs::read_to_string(root.join(&copy))
        .expect("copy reads")
        .contains("Edited elsewhere"));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn card_delete_succeeds_when_version_matches() {
    let root = test_workspace("delete_match_card");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    write_card_file(
        path.clone(),
        "card_ok.md".to_string(),
        card_markdown("card_ok", "2026-06-27T00:00:00.000Z", "Body"),
        None,
    )
    .expect("card writes");

    // The expected version still matches disk: the delete lands cleanly.
    let matched = delete_card_file(
        path.clone(),
        "card_ok.md".to_string(),
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("delete returns");
    assert!(!matched.conflict);
    assert!(matched.copy_path.is_none());
    assert!(!root.join("cards/card_ok.md").exists());

    // Deleting an already-missing card is an idempotent success, not a conflict.
    let again = delete_card_file(
        path.clone(),
        "card_ok.md".to_string(),
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("second delete returns");
    assert!(!again.conflict);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn board_delete_refuses_on_version_mismatch() {
    let root = test_workspace("delete_conflict_board");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let board = |updated: &str| {
        format!(
            "{{\n  \"schemaVersion\": 1,\n  \"id\": \"board_del\",\n  \"name\": \"Launch\",\n  \"lists\": [],\n  \"createdAt\": \"2026-06-27T00:00:00.000Z\",\n  \"updatedAt\": \"{updated}\"\n}}\n"
        )
    };
    write_board_file(
        path.clone(),
        "board_del.json".to_string(),
        board("2026-06-27T05:00:00.000Z"),
        None,
    )
    .expect("board writes");

    let result = delete_board_file(
        path.clone(),
        "board_del.json".to_string(),
        Some("2026-06-27T00:00:00.000Z".to_string()),
    )
    .expect("delete returns");

    assert!(result.conflict);
    let copy = result.copy_path.expect("a conflict copy is preserved");
    assert!(copy.starts_with(".workspace/conflicts/board_del_conflict_"));
    assert!(root.join("boards/board_del.json").exists(), "board is not deleted");

    let _ = fs::remove_dir_all(root);
}

#[test]
fn list_and_delete_conflicts_round_trip() {
    let root = test_workspace("list_conflicts");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    // A card-side conflict copy (lives in cards/) and a workspace-side one.
    let card_copy = write_conflict_copy(
        path.clone(),
        "cards".to_string(),
        "card_x.md".to_string(),
        card_markdown("card_x", "2026-06-27T02:00:00.000Z", "Local"),
    )
    .expect("card copy writes");
    let board_copy = write_conflict_copy(
        path.clone(),
        ".workspace/conflicts".to_string(),
        "board_y.json".to_string(),
        "{\"id\":\"board_y\",\"updatedAt\":\"2026-06-27T02:00:00.000Z\"}".to_string(),
    )
    .expect("board copy writes");

    let listed = list_conflicts(path.clone()).expect("conflicts list");
    assert_eq!(listed.len(), 2, "both copies are enumerated");
    assert!(listed.iter().any(|item| item.relative_path == card_copy));
    assert!(listed.iter().any(|item| item.relative_path == board_copy));
    assert!(listed
        .iter()
        .find(|item| item.relative_path == board_copy)
        .is_some_and(|item| item.content.contains("board_y")));

    // A live card is not mistaken for a conflict artifact.
    write_card_file(
        path.clone(),
        "card_live.md".to_string(),
        card_markdown("card_live", "2026-06-27T00:00:00.000Z", "Body"),
        None,
    )
    .expect("live card writes");
    assert_eq!(
        list_conflicts(path.clone()).expect("conflicts list").len(),
        2,
        "the live card is not listed as a conflict"
    );

    // Resolving discards a single artifact; unknown/live paths are rejected.
    delete_conflict_file(path.clone(), card_copy.clone()).expect("card copy discarded");
    assert_eq!(list_conflicts(path.clone()).expect("relist").len(), 1);
    delete_conflict_file(path.clone(), "cards/card_live.md".to_string())
        .expect_err("a live card cannot be discarded as a conflict");
    delete_conflict_file(path.clone(), "boards/board_y.json".to_string())
        .expect_err("unknown conflict directory rejected");

    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn unreadable_text_files_are_reported_without_failing_workspace_load() {
    let root = test_workspace("invalid_utf8");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");
    fs::write(root.join("cards/bad.md"), [0xff, 0xfe]).expect("invalid card writes");

    let files = load_workspace(path).await.expect("workspace loads");

    assert!(files.cards.is_empty());
    assert_eq!(files.warnings.len(), 1);
    assert!(files.warnings[0].contains("bad.md could not be read"));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn attachments_are_copied_and_deleted_with_their_card() {
    let root = test_workspace("attachments");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let source = root.join("source.txt");
    fs::write(&source, b"hello attachment").expect("source writes");

    let size = add_attachment(
        path.clone(),
        "card_att".to_string(),
        "att_1-source.txt".to_string(),
        source.to_string_lossy().to_string(),
    )
    .expect("attachment copies");
    assert_eq!(size, 16);

    let stored = root.join("attachments/card_att/att_1-source.txt");
    assert!(stored.exists());
    assert_eq!(
        fs::read(&stored).expect("stored reads"),
        b"hello attachment"
    );

    write_card_file(
        path.clone(),
        "card_att.md".to_string(),
        card_markdown("card_att", "2026-06-27T00:00:00.000Z", "Body"),
        None,
    )
    .expect("card writes");
    delete_card_file(path.clone(), "card_att.md".to_string(), None).expect("card deletes");
    assert!(!root.join("attachments/card_att").exists());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn delete_attachment_removes_file_and_empty_folder() {
    let root = test_workspace("attachment_delete");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let source = root.join("logo.png");
    fs::write(&source, b"png-bytes").expect("source writes");
    add_attachment(
        path.clone(),
        "card_x".to_string(),
        "att_2-logo.png".to_string(),
        source.to_string_lossy().to_string(),
    )
    .expect("attachment copies");

    delete_attachment(
        path.clone(),
        "card_x".to_string(),
        "att_2-logo.png".to_string(),
    )
    .expect("attachment deletes");
    assert!(!root.join("attachments/card_x/att_2-logo.png").exists());
    assert!(!root.join("attachments/card_x").exists());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn image_attachment_preview_reads_only_supported_images() {
    let root = test_workspace("attachment_preview");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let source = root.join("logo.png");
    fs::write(&source, b"png-bytes").expect("source writes");
    add_attachment(
        path.clone(),
        "card_x".to_string(),
        "att_2-logo.png".to_string(),
        source.to_string_lossy().to_string(),
    )
    .expect("attachment copies");

    let preview =
        attachment_preview(&path, "card_x", "att_2-logo.png").expect("image preview reads");
    assert_eq!(preview, b"png-bytes");

    let source = root.join("notes.txt");
    fs::write(&source, b"text").expect("source writes");
    add_attachment(
        path.clone(),
        "card_x".to_string(),
        "att_3-notes.txt".to_string(),
        source.to_string_lossy().to_string(),
    )
    .expect("attachment copies");
    let unsupported =
        attachment_preview(&path, "card_x", "att_3-notes.txt").expect_err("text preview rejected");
    assert!(unsupported.contains("supported image"));

    let _ = fs::remove_dir_all(root);
}

#[tokio::test(flavor = "current_thread")]
async fn attachment_preview_io_does_not_block_the_async_runtime() {
    let operation = tokio::spawn(run_attachment_io_with_timeout(
        Duration::from_secs(1),
        || {
            thread::sleep(Duration::from_millis(75));
            Ok(42)
        },
    ));

    tokio::time::timeout(
        Duration::from_millis(30),
        tokio::time::sleep(Duration::from_millis(5)),
    )
    .await
    .expect("the runtime stays responsive while attachment IO is blocked");
    assert_eq!(operation.await.expect("preview task joins"), Ok(42));
}

#[tokio::test]
async fn attachment_preview_io_times_out_without_waiting_for_the_blocking_task() {
    let (started_tx, started_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let error = run_attachment_io_with_timeout(Duration::from_millis(50), move || {
        started_tx.send(()).expect("test observes the blocking task");
        release_rx.recv().expect("test releases the blocking task");
        Ok(())
    })
    .await
    .expect_err("slow attachment IO times out");

    assert!(error.contains("cloud storage"));
    started_rx
        .recv_timeout(Duration::from_millis(20))
        .expect("the blocking task started before the timeout");
    release_tx
        .send(())
        .expect("the detached blocking task is still alive after the timeout");
}

#[test]
fn thumbnail_downscales_caches_and_falls_back() {
    let root = test_workspace("attachment_thumbnail");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    // A large opaque image: adding it should pre-build both cached tiers on disk.
    let big = root.join("big.png");
    image::RgbImage::from_fn(3000, 2000, |x, y| {
        image::Rgb([(x % 256) as u8, (y % 256) as u8, 128])
    })
    .save(&big)
    .expect("source image writes");

    add_attachment(
        path.clone(),
        "card_img".to_string(),
        "att_1-big.png".to_string(),
        big.to_string_lossy().to_string(),
    )
    .expect("attachment copies");

    let cached = root.join("attachments/card_img/.thumbnails/att_1-big.png.jpg");
    let cached_preview = root.join("attachments/card_img/.thumbnails/att_1-big.png.preview.jpg");
    assert!(cached.exists(), "add_attachment pre-builds a cached thumbnail");
    assert!(
        cached_preview.exists(),
        "add_attachment pre-builds a cached lightbox preview"
    );

    let thumbnail = attachment_rendering(&path, "card_img", "att_1-big.png", &THUMBNAIL_TIER)
        .expect("thumbnail reads");
    // The 3000x2000 original is shrunk to fit the 640px budget so a huge image is
    // never decoded at full resolution just to paint a thumbnail.
    let decoded = image::load_from_memory(&thumbnail).expect("thumbnail decodes");
    assert_eq!(
        decoded.width().max(decoded.height()),
        640,
        "thumbnail fits the 640px budget"
    );

    // The lightbox tier shrinks the same original to the larger 2560px budget: big
    // enough to look full-quality fit-to-screen, small enough to open instantly.
    let large = attachment_rendering(&path, "card_img", "att_1-big.png", &LIGHTBOX_TIER)
        .expect("large preview reads");
    let decoded_large = image::load_from_memory(&large).expect("large preview decodes");
    assert_eq!(
        decoded_large.width().max(decoded_large.height()),
        2560,
        "large preview fits the 2560px budget"
    );

    // A transparent source is cached as PNG so its alpha survives.
    let logo = root.join("logo.png");
    image::RgbaImage::from_fn(800, 800, |x, _| {
        image::Rgba([200, 100, 50, (x % 256) as u8])
    })
    .save(&logo)
    .expect("logo writes");
    add_attachment(
        path.clone(),
        "card_img".to_string(),
        "att_2-logo.png".to_string(),
        logo.to_string_lossy().to_string(),
    )
    .expect("logo copies");
    let logo_thumb = attachment_rendering(&path, "card_img", "att_2-logo.png", &THUMBNAIL_TIER)
        .expect("logo thumbnail reads");
    assert!(!logo_thumb.is_empty());
    // A source with transparency is cached as PNG so its alpha survives.
    assert!(root
        .join("attachments/card_img/.thumbnails/att_2-logo.png.png")
        .exists());

    // A non-raster attachment falls back to the raw bytes rather than erroring.
    let svg = root.join("vector.svg");
    let svg_bytes = b"<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>";
    fs::write(&svg, svg_bytes).expect("svg writes");
    add_attachment(
        path.clone(),
        "card_img".to_string(),
        "att_3-vector.svg".to_string(),
        svg.to_string_lossy().to_string(),
    )
    .expect("svg copies");
    let svg_thumb = attachment_rendering(&path, "card_img", "att_3-vector.svg", &THUMBNAIL_TIER)
        .expect("svg falls back to raw preview");
    assert_eq!(svg_thumb, svg_bytes, "undecodable formats return raw bytes");

    // Deleting an attachment clears every cached tier too.
    delete_attachment(
        path.clone(),
        "card_img".to_string(),
        "att_1-big.png".to_string(),
    )
    .expect("attachment deletes");
    assert!(!cached.exists(), "delete removes the cached thumbnail");
    assert!(
        !cached_preview.exists(),
        "delete removes the cached lightbox preview"
    );

    let _ = fs::remove_dir_all(root);
}

#[test]
fn attachment_commands_reject_path_traversal() {
    let root = test_workspace("attachment_traversal");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let source = root.join("data.bin");
    fs::write(&source, b"x").expect("source writes");
    let source_path = source.to_string_lossy().to_string();

    let bad_card = add_attachment(
        path.clone(),
        "..".to_string(),
        "att.bin".to_string(),
        source_path.clone(),
    )
    .expect_err("traversal card id rejected");
    assert!(bad_card.contains("Invalid attachment path"));

    let bad_name = add_attachment(
        path,
        "card_ok".to_string(),
        "../escape.bin".to_string(),
        source_path,
    )
    .expect_err("traversal stored name rejected");
    assert!(bad_name.contains("Invalid attachment path"));

    let _ = fs::remove_dir_all(root);
}

#[test]
fn export_calendar_writes_ics_into_exports_folder() {
    let root = test_workspace("export_calendar");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let ics = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n".to_string();
    let relative = export_calendar(path, ics.clone()).expect("calendar exports");
    assert_eq!(relative, "exports/limn-due-dates.ics");

    let written = root.join("exports/limn-due-dates.ics");
    assert!(written.exists());
    assert_eq!(fs::read_to_string(&written).expect("ics reads"), ics);

    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn post_slack_sends_expected_payload() {
    let server = TestHttpServer::start(200, "ok");
    post_slack(server.url(), "Task completed: Demo".to_string())
        .await
        .expect("slack post succeeds");

    let request = server.request();
    assert!(request.contains("POST / HTTP/1.1"));
    assert!(request.contains(r#""text":"Task completed: Demo""#));
}

#[tokio::test]
async fn post_slack_reports_non_success_status() {
    let server = TestHttpServer::start(500, "nope");
    let error = post_slack(server.url(), "Task completed: Demo".to_string())
        .await
        .expect_err("slack post fails");

    assert!(error.contains("Slack webhook returned 500"));
    assert!(server
        .request()
        .contains(r#""text":"Task completed: Demo""#));
}

#[test]
fn cloud_storage_hint_recognizes_known_providers() {
    assert_eq!(
        cloud_storage_hint("/Users/me/Library/CloudStorage/GoogleDrive-me/limn"),
        Some("Google Drive".to_string())
    );
    assert_eq!(
        cloud_storage_hint("C:\\Users\\me\\Dropbox\\limn"),
        Some("Dropbox".to_string())
    );
    assert_eq!(
        cloud_storage_hint("/Users/me/Library/Mobile Documents/com~apple~CloudDocs/limn"),
        Some("iCloud Drive".to_string())
    );
    assert_eq!(
        cloud_storage_hint("/Users/me/OneDrive/limn"),
        Some("OneDrive".to_string())
    );
    // A generic CloudStorage mount we don't have a specific label for.
    assert_eq!(
        cloud_storage_hint("/Users/me/Library/CloudStorage/Something-else/limn"),
        Some("a cloud storage folder".to_string())
    );
    // An ordinary local path is not flagged.
    assert_eq!(cloud_storage_hint("/Users/me/Documents/limn"), None);
}

#[tokio::test]
async fn load_workspace_meta_returns_boards_card_count_and_cloud_hint() {
    let root = test_workspace("meta_load");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    for (id, updated) in [("card_a", "2026-06-27T00:00:00.000Z"), ("card_b", "2026-06-27T00:00:00.000Z")] {
        let markdown = card_markdown(id, updated, "Body");
        write_card_file(path.clone(), format!("{id}.md"), markdown, None).expect("card writes");
    }

    let meta = load_workspace_meta(path.clone()).await.expect("meta loads");
    assert_eq!(meta.card_count, 2, "card count reflects files without reading them");
    assert!(meta.settings.contains("schemaVersion"));
    // A plain temp path is not a cloud folder.
    assert_eq!(meta.cloud_hint, None);

    let _ = fs::remove_dir_all(root);
}

#[tokio::test]
async fn read_workspace_files_returns_content_and_flags_missing() {
    let root = test_workspace("read_files");
    let path = root.to_string_lossy().to_string();
    init_workspace(path.clone()).expect("workspace initializes");

    let markdown = card_markdown("card_here", "2026-06-27T00:00:00.000Z", "Present");
    write_card_file(path.clone(), "card_here.md".to_string(), markdown, None).expect("card writes");

    let results = read_workspace_files(
        path.clone(),
        vec![
            FileRef { dir: "cards".to_string(), name: "card_here.md".to_string() },
            FileRef { dir: "cards".to_string(), name: "card_missing.md".to_string() },
        ],
    )
    .await
    .expect("targeted read succeeds");

    let present = results.iter().find(|r| r.file_name == "card_here.md").expect("present result");
    assert!(present.content.as_deref().unwrap_or_default().contains("Present"));
    let missing = results.iter().find(|r| r.file_name == "card_missing.md").expect("missing result");
    assert!(missing.content.is_none(), "a deleted file reports no content");

    // A directory outside the allow-list is rejected outright.
    assert!(read_workspace_files(
        path.clone(),
        vec![FileRef { dir: "..".to_string(), name: "secret.md".to_string() }],
    )
    .await
    .is_err());

    let _ = fs::remove_dir_all(root);
}

fn test_workspace(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!(
        "limn_{name}_{}",
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
    ));
    let _ = fs::remove_dir_all(&root);
    root
}

fn card_markdown(id: &str, updated_at: &str, body: &str) -> String {
    format!(
        "---\nid: {id}\ntitle: Test card\nboardId: board_main\nlistId: todo\nassignees: []\nlabels: []\ndue: \ncompleted: false\narchived: false\ncreatedAt: 2026-06-27T00:00:00.000Z\nupdatedAt: {updated_at}\nactivity: []\n---\n{body}\n"
    )
}

struct TestHttpServer {
    address: String,
    handle: thread::JoinHandle<String>,
}

impl TestHttpServer {
    fn start(status: u16, body: &'static str) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("test server binds");
        let address = listener
            .local_addr()
            .expect("test server address")
            .to_string();
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("test server accepts request");
            let mut request = Vec::new();
            let mut buffer = [0_u8; 4096];
            loop {
                let read = stream.read(&mut buffer).expect("request reads");
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
                if request.windows(4).any(|window| window == b"\r\n\r\n") {
                    let text = String::from_utf8_lossy(&request);
                    let content_length = text
                        .lines()
                        .find_map(|line| line.strip_prefix("content-length: "))
                        .or_else(|| {
                            text.lines()
                                .find_map(|line| line.strip_prefix("Content-Length: "))
                        })
                        .and_then(|value| value.trim().parse::<usize>().ok())
                        .unwrap_or(0);
                    let header_len = request
                        .windows(4)
                        .position(|window| window == b"\r\n\r\n")
                        .map(|index| index + 4)
                        .unwrap_or(request.len());
                    if request.len() >= header_len + content_length {
                        break;
                    }
                }
            }

            let response = format!(
                "HTTP/1.1 {status} OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream
                .write_all(response.as_bytes())
                .expect("test response writes");
            String::from_utf8_lossy(&request).to_string()
        });

        Self { address, handle }
    }

    fn url(&self) -> String {
        format!("http://{}", self.address)
    }

    fn request(self) -> String {
        self.handle.join().expect("test server joins")
    }
}

fn repair_card_fixture(updated_at: &str) -> String {
    format!(
        "---\nid: \"card_a\"\ntitle: \"Layout\"\nupdatedAt: \"{updated_at}\"\nsubtasks: [{{\"id\":\"s1\",\"title\":\"One\"}},{{\"id\":\"s2\",\"title\":\"Two\"}}]\ncomments: []\n---\nNotes\n"
    )
}

#[test]
fn card_repair_restores_a_truncated_copy_of_the_snapshot_version() {
    let root = test_workspace("card_repair_restore");
    let store = root.join("snapshots");
    fs::create_dir_all(root.join("cards")).expect("cards dir");
    let workspace = root.to_string_lossy().to_string();
    let full = repair_card_fixture("2026-09-15T20:24:51.524Z");

    // First load records the intact card as a snapshot.
    let mut content = full.clone();
    let warnings = card_repair::snapshot_and_restore(
        &store,
        &workspace,
        &root,
        &mut [("card_a.md", &mut content)],
    );
    assert!(warnings.is_empty());

    // The file is later cut off mid-line after the updatedAt line.
    let damaged = full[..full.find("\"s2\"").unwrap()].to_string();
    fs::write(root.join("cards/card_a.md"), &damaged).expect("write damaged");
    let mut content = damaged.clone();
    let warnings = card_repair::snapshot_and_restore(
        &store,
        &workspace,
        &root,
        &mut [("card_a.md", &mut content)],
    );

    assert_eq!(warnings.len(), 1);
    assert_eq!(content, full);
    assert_eq!(fs::read_to_string(root.join("cards/card_a.md")).unwrap(), full);
    let backups: Vec<_> = fs::read_dir(root.join(".workspace/damaged"))
        .expect("backup dir")
        .flatten()
        .collect();
    assert_eq!(backups.len(), 1);
    assert_eq!(fs::read_to_string(backups[0].path()).unwrap(), damaged);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn card_repair_leaves_damage_it_cannot_prove_lossless() {
    let root = test_workspace("card_repair_refuse");
    let store = root.join("snapshots");
    fs::create_dir_all(root.join("cards")).expect("cards dir");
    let workspace = root.to_string_lossy().to_string();
    let old = repair_card_fixture("2026-09-01T00:00:00.000Z");
    let mut content = old.clone();
    card_repair::snapshot_and_restore(&store, &workspace, &root, &mut [("card_a.md", &mut content)]);

    // A newer version cut off: its prefix differs from the older snapshot.
    let newer = repair_card_fixture("2026-09-15T20:24:51.524Z");
    let damaged_newer = newer[..newer.find("\"s2\"").unwrap()].to_string();
    // The same version cut before updatedAt: its version can't be confirmed.
    let damaged_early = old[..old.find("updatedAt").unwrap()].to_string();

    for damaged in [damaged_newer, damaged_early] {
        fs::write(root.join("cards/card_a.md"), &damaged).expect("write damaged");
        let mut content = damaged.clone();
        let warnings = card_repair::snapshot_and_restore(
            &store,
            &workspace,
            &root,
            &mut [("card_a.md", &mut content)],
        );
        assert!(warnings.is_empty());
        assert_eq!(content, damaged);
        assert_eq!(fs::read_to_string(root.join("cards/card_a.md")).unwrap(), damaged);
    }
    assert!(!root.join(".workspace/damaged").exists());

    let _ = fs::remove_dir_all(root);
}

#[test]
fn card_repair_detects_unclosed_frontmatter() {
    assert!(card_repair::is_intact_card(&repair_card_fixture("x")));
    assert!(card_repair::is_intact_card("---\r\nid: \"a\"\r\n---\r\n"));
    assert!(!card_repair::is_intact_card("---\nid: \"a\"\nsubtasks: [{"));
    assert!(!card_repair::is_intact_card(""));
}

#[test]
fn init_writes_agents_guide_and_claude_pointer() {
    let root = test_workspace("agents_new");
    init_workspace(root.to_string_lossy().to_string()).expect("workspace initializes");

    let agents = fs::read_to_string(root.join("AGENTS.md")).expect("AGENTS.md written");
    assert!(agents.starts_with("<!-- limn-agents "));
    assert!(agents.contains("# Limn workspace: guide for AI agents"));
    assert!(agents.trim_end().ends_with("<!-- /limn-agents -->"));
    assert_eq!(fs::read_to_string(root.join("CLAUDE.md")).unwrap(), "@AGENTS.md\n");

    // A second open leaves both files exactly as they are.
    let before = fs::metadata(root.join("AGENTS.md")).unwrap().modified().unwrap();
    init_workspace(root.to_string_lossy().to_string()).expect("workspace re-initializes");
    assert_eq!(fs::read_to_string(root.join("AGENTS.md")).unwrap(), agents);
    assert_eq!(fs::metadata(root.join("AGENTS.md")).unwrap().modified().unwrap(), before);

    let _ = fs::remove_dir_all(root);
}

#[test]
fn agents_guide_keeps_peoples_own_notes() {
    let root = test_workspace("agents_existing");
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("AGENTS.md"), "# Our notes\nBe nice.").unwrap();
    fs::write(root.join("CLAUDE.md"), "Mine\n").unwrap();
    init_workspace(root.to_string_lossy().to_string()).expect("workspace initializes");

    let agents = fs::read_to_string(root.join("AGENTS.md")).unwrap();
    assert!(agents.starts_with("# Our notes\nBe nice.\n\n<!-- limn-agents "));
    assert_eq!(fs::read_to_string(root.join("CLAUDE.md")).unwrap(), "Mine\n");

    let _ = fs::remove_dir_all(root);
}

#[test]
fn agents_guide_refreshes_forward_but_never_downgrades() {
    use super::agents_file::{managed_section, next_agents_content};

    let old = format!("Intro\n\n{}Outro\n", managed_section("0.9.0").replace("Limn workspace", "Old guide"));
    let refreshed = next_agents_content(Some(&old), "0.9.8").expect("older section is refreshed");
    assert_eq!(refreshed, format!("Intro\n\n{}Outro\n", managed_section("0.9.8")));
    assert_eq!(next_agents_content(Some(&refreshed), "0.9.8"), None);

    let newer = format!("Intro\n\n{}", managed_section("0.10.0"));
    assert_eq!(next_agents_content(Some(&newer), "0.9.8"), None);
}

#[test]
fn pairing_card_and_notes_stay_in_the_forme_folder() {
    use crate::pairing;
    let root = std::env::temp_dir().join(format!("limn-pairing-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    struct Dir(std::path::PathBuf);
    impl Dir {
        fn path(&self) -> &std::path::Path {
            &self.0
        }
    }
    let dir = Dir(root);
    assert_eq!(pairing::read_card(dir.path(), "atrium"), None);
    pairing::write_card(dir.path(), "limn", "{\"app\":\"limn\"}").unwrap();
    assert_eq!(pairing::read_card(dir.path(), "limn").as_deref(), Some("{\"app\":\"limn\"}"));
    assert_eq!(pairing::read_card(dir.path(), "../limn"), None);
    assert!(pairing::send_note(dir.path(), "../x", "{}").is_err());

    let first = pairing::send_note(dir.path(), "atrium", "{\"n\":1}").unwrap();
    let second = pairing::send_note(dir.path(), "atrium", "{\"n\":2}").unwrap();
    assert!(first < second, "note names sort by time");
    let notes = dir.path().join("notes").join("atrium");
    assert_eq!(std::fs::read_to_string(notes.join(&first)).unwrap(), "{\"n\":1}");
    // No half-written dot-files are left behind.
    assert_eq!(std::fs::read_dir(&notes).unwrap().count(), 2);
    let _ = std::fs::remove_dir_all(dir.path());
}

#[test]
fn notes_for_limn_are_read_and_cleared_with_their_picture() {
    use crate::pairing;
    let dir = std::env::temp_dir().join(format!("limn-inbox-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    assert!(pairing::read_notes(&dir, "limn").is_empty());

    let notes = dir.join("notes").join("limn");
    let files = dir.join("files");
    std::fs::create_dir_all(&notes).unwrap();
    std::fs::create_dir_all(&files).unwrap();
    std::fs::write(notes.join("2-b.json"), "{\"n\":2}").unwrap();
    std::fs::write(notes.join("1-a.json"), "{\"n\":1}").unwrap();
    // Half-written, oddly named and oversized files are never read.
    std::fs::write(notes.join(".3-c.json.tmp"), "{").unwrap();
    std::fs::write(notes.join("not a note.json"), "{}").unwrap();
    std::fs::write(notes.join("9-big.json"), "x".repeat(65 * 1024)).unwrap();
    let read = pairing::read_notes(&dir, "limn");
    assert_eq!(read, [("1-a.json".to_string(), "{\"n\":1}".to_string()), ("2-b.json".to_string(), "{\"n\":2}".to_string())]);

    std::fs::write(files.join("1-a.png"), b"png").unwrap();
    std::fs::write(dir.join("keep.png"), b"png").unwrap();
    assert_eq!(pairing::picture(&dir, "1-a.png"), Some(files.join("1-a.png")));
    for odd in ["../keep.png", "1-a.json", "", ".png", "missing.png", "/etc/hosts"] {
        assert_eq!(pairing::picture(&dir, odd), None, "{odd}");
    }

    assert!(pairing::note_done(&dir, "limn", "../../keep.png", None).is_err());
    pairing::note_done(&dir, "limn", "2-b.json", Some("../keep.png")).unwrap();
    pairing::note_done(&dir, "limn", "1-a.json", Some("1-a.png")).unwrap();
    pairing::note_done(&dir, "limn", "1-a.json", Some("1-a.png")).unwrap();
    assert!(pairing::read_notes(&dir, "limn").is_empty());
    assert!(!files.join("1-a.png").exists());
    assert!(dir.join("keep.png").exists(), "only pictures in files/ are removed");
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn opening_a_folder_never_makes_a_workspace() {
    let root = test_workspace("not_set_up");
    let path = root.to_string_lossy().to_string();
    fs::create_dir_all(&root).expect("folder");
    assert!(load_workspace(path.clone()).await.is_err());
    assert!(load_workspace_meta(path.clone()).await.is_err());
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0, "nothing was written");

    setup::set_up_workspace(path.clone(), " Two Embers ".to_string()).await.expect("sets up");
    let files = load_workspace(path.clone()).await.expect("loads");
    assert!(files.settings.contains("\"workspaceName\": \"Two Embers\""));
    // Someone else's workspace that synced in meanwhile keeps its name.
    setup::set_up_workspace(path.clone(), "Other".to_string()).await.expect("sets up");
    assert_eq!(folders::project(&folders::LIMN, &root).name, "Two Embers");

    let _ = fs::remove_dir_all(&root);
    let gone = load_workspace(path).await.err().expect("missing folder");
    assert!(gone.contains("Can't find"), "{gone}");
    assert!(!root.exists(), "a missing folder isn't made again");
}
