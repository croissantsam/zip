/*
 * Zip engine C ABI, version 2.
 *
 * The Rust crate zip-ffi and this header must change together. Callers own
 * ZipEngine handles and must destroy them exactly once. Context and page
 * identifiers are valid only for the engine that created them.
 *
 * The ABI is not thread-safe. Do not use one handle from two threads at once.
 */

#ifndef ZIP_H
#define ZIP_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define ZIP_ABI_VERSION 2

typedef struct ZipEngine ZipEngine;

typedef enum ZipStatus {
    ZIP_STATUS_OK = 0,
    ZIP_STATUS_NULL_POINTER = 1,
    ZIP_STATUS_INVALID_ARGUMENT = 2,
    ZIP_STATUS_UNKNOWN_CONTEXT = 3,
    ZIP_STATUS_UNKNOWN_PAGE = 4,
    ZIP_STATUS_LIMIT_REACHED = 5,
    ZIP_STATUS_INVALID_URL = 6,
    ZIP_STATUS_UNSUPPORTED_SCHEME = 7,
    ZIP_STATUS_UNSUPPORTED_URL = 8,
    ZIP_STATUS_SHUTDOWN = 9,
    ZIP_STATUS_ID_EXHAUSTED = 10,
    ZIP_STATUS_BUFFER_TOO_SMALL = 11,
    ZIP_STATUS_INTERNAL_ERROR = 12,
    ZIP_STATUS_EVENT_QUEUE_FULL = 13,
    ZIP_STATUS_NETWORK_ERROR = 14
} ZipStatus;

typedef enum ZipEventKind {
    ZIP_EVENT_NONE = 0,
    ZIP_EVENT_PAGE_CREATED = 1,
    ZIP_EVENT_PAGE_CLOSED = 2,
    ZIP_EVENT_NAVIGATION_STARTED = 3,
    ZIP_EVENT_NAVIGATION_COMMITTED = 4,
    ZIP_EVENT_NAVIGATION_FINISHED = 5,
    ZIP_EVENT_LIFECYCLE_CHANGED = 6,
    ZIP_EVENT_VIEWPORT_CHANGED = 7,
    ZIP_EVENT_NAVIGATION_FAILED = 8
} ZipEventKind;

typedef enum ZipDocumentLifecycle {
    ZIP_LIFECYCLE_EMPTY = 0,
    ZIP_LIFECYCLE_LOADING = 1,
    ZIP_LIFECYCLE_INTERACTIVE = 2,
    ZIP_LIFECYCLE_COMPLETE = 3
} ZipDocumentLifecycle;

typedef struct ZipEvent {
    ZipEventKind kind;
    ZipDocumentLifecycle lifecycle;
    uint64_t page_id;
    uint64_t navigation_id;
    uint32_t viewport_width;
    uint32_t viewport_height;
} ZipEvent;

typedef struct ZipPageState {
    ZipDocumentLifecycle lifecycle;
    uint32_t viewport_width;
    uint32_t viewport_height;
    size_t url_length;
} ZipPageState;

typedef enum ZipFontKind {
    ZIP_FONT_REGULAR = 0,
    ZIP_FONT_BOLD = 1,
    ZIP_FONT_ITALIC = 2,
    ZIP_FONT_BOLD_ITALIC = 3,
    ZIP_FONT_FALLBACK = 4
} ZipFontKind;

/* Returns the ABI version of the linked library. */
uint32_t zip_abi_version(void);

/* Creates an engine. Returns an owned handle, or NULL on allocation failure. */
ZipEngine *zip_engine_create(void);

/* Destroys an engine and releases all contexts and pages. */
void zip_engine_destroy(ZipEngine *engine);

/* Creates a browser context and writes its non-zero identifier. */
ZipStatus zip_engine_create_context(ZipEngine *engine, uint64_t *out_context_id);

/* Closes a context and all pages that it owns. */
ZipStatus zip_engine_close_context(ZipEngine *engine, uint64_t context_id);

/* Creates a page and writes its non-zero identifier. */
ZipStatus zip_engine_create_page(ZipEngine *engine,
                                 uint64_t context_id,
                                 uint32_t width,
                                 uint32_t height,
                                 uint64_t *out_page_id);

/* Closes a page. */
ZipStatus zip_engine_close_page(ZipEngine *engine, uint64_t page_id);

/* Starts a navigation. The URL must be NUL-terminated UTF-8. */
ZipStatus zip_engine_navigate(ZipEngine *engine,
                              uint64_t page_id,
                              const char *url,
                              uint64_t *out_navigation_id);

/* Changes a page viewport. */
ZipStatus zip_engine_set_viewport(ZipEngine *engine,
                                  uint64_t page_id,
                                  uint32_t width,
                                  uint32_t height);

/*
 * Runs one bounded turn of the live script realm of a page: timers whose
 * delay passed, finished network responses and their microtasks. Writes 1 to
 * *out_work when the turn did work and the page should be copied again, and 0
 * otherwise.
 */
ZipStatus zip_engine_tick_page(ZipEngine *engine,
                               uint64_t page_id,
                               uint8_t *out_work);

/*
 * Page input. Coordinates are CSS pixels from the top left of the viewport.
 * Each call writes 1 to *out_work when the page changed and the host should
 * copy a new frame, and 0 otherwise. A non-finite coordinate returns
 * ZIP_STATUS_INVALID_ARGUMENT. A left press and release on the same element
 * fire a trusted click; a script's link or control default action runs
 * through the same DOM path as a browser.
 */
ZipStatus zip_engine_pointer_move(ZipEngine *engine,
                                  uint64_t page_id,
                                  float x,
                                  float y,
                                  uint8_t *out_work);

ZipStatus zip_engine_pointer_press(ZipEngine *engine,
                                   uint64_t page_id,
                                   float x,
                                   float y,
                                   int32_t button,
                                   uint8_t *out_work);

ZipStatus zip_engine_pointer_release(ZipEngine *engine,
                                     uint64_t page_id,
                                     float x,
                                     float y,
                                     int32_t button,
                                     uint8_t *out_work);

/*
 * Keyboard input. `key` is a DOM key name such as "a", "Enter" or "Tab";
 * `code` is a DOM code such as "KeyA". Both are NUL-terminated UTF-8.
 */
ZipStatus zip_engine_key_press(ZipEngine *engine,
                               uint64_t page_id,
                               const char *key,
                               const char *code,
                               uint8_t repeat,
                               uint8_t *out_work);

ZipStatus zip_engine_key_release(ZipEngine *engine,
                                 uint64_t page_id,
                                 const char *key,
                                 const char *code,
                                 uint8_t *out_work);

/* Polls one event. Sets kind to ZIP_EVENT_NONE when the queue is empty. */
ZipStatus zip_engine_poll_event(ZipEngine *engine, ZipEvent *out_event);

/* Reads a page snapshot. */
ZipStatus zip_engine_page_state(ZipEngine *engine,
                                uint64_t page_id,
                                ZipPageState *out_state);

/*
 * Copies the committed URL. out_length receives the byte length without the
 * NUL terminator. A buffer of out_length + 1 bytes is required. A null or too
 * small buffer returns ZIP_STATUS_BUFFER_TOO_SMALL after writing the length.
 */
ZipStatus zip_engine_copy_page_url(ZipEngine *engine,
                                   uint64_t page_id,
                                   char *buffer,
                                   size_t capacity,
                                   size_t *out_length);

/*
 * Copies the page title. The buffer rules are the same as
 * zip_engine_copy_page_url. A page without a title gives a length of 0 and
 * needs a one-byte buffer. The title is a safe summary: the document stays
 * private to the engine.
 */
ZipStatus zip_engine_copy_page_title(ZipEngine *engine,
                                     uint64_t page_id,
                                     char *buffer,
                                     size_t capacity,
                                     size_t *out_length);

/*
 * Copies the failure message of the last network navigation of a page. The
 * buffer rules are the same as zip_engine_copy_page_url. A page with no
 * navigation failure gives a length of 0 and needs a one-byte buffer.
 */
ZipStatus zip_engine_copy_page_error(ZipEngine *engine,
                                     uint64_t page_id,
                                     char *buffer,
                                     size_t capacity,
                                     size_t *out_length);

/*
 * Copies the pixels of the current page into a caller buffer: 8-bit RGBA,
 * row-major from the top row, four bytes per pixel, at the page viewport size
 * multiplied by the device scale. out_width and out_height receive that size,
 * and out_length the byte count.
 * A buffer of that many bytes is required; a null or too small buffer returns
 * ZIP_STATUS_BUFFER_TOO_SMALL after writing the size. The page document stays
 * private to the engine: only pixels leave.
 */
ZipStatus zip_engine_copy_page_pixels(ZipEngine *engine,
                                      uint64_t page_id,
                                      uint8_t *buffer,
                                      size_t capacity,
                                      uint32_t *out_width,
                                      uint32_t *out_height,
                                      size_t *out_length);

/*
 * Sets the device pixel ratio used to paint a page, such as 2.0 on a Retina
 * screen. The viewport stays in CSS pixels; the copied page image is the
 * viewport multiplied by `scale` pixels wide and tall, and text, borders and
 * shadows paint at that resolution. Returns ZIP_STATUS_INVALID_ARGUMENT when
 * `scale` is not finite or outside 0.5 to 4.0, which leaves the page unchanged.
 */
ZipStatus zip_engine_set_page_device_scale(ZipEngine *engine,
                                           uint64_t page_id,
                                           float scale);

/*
 * Sets the default font of a page from a TrueType or OpenType file. The engine
 * copies the bytes. Text that names no font, and any generic family, draws
 * with this font instead of the synthetic test squares. Returns
 * ZIP_STATUS_INVALID_ARGUMENT when the bytes do not parse. Shorthand for
 * zip_engine_set_page_font with ZIP_FONT_REGULAR.
 */
ZipStatus zip_engine_set_page_default_font(ZipEngine *engine,
                                           uint64_t page_id,
                                           const uint8_t *data,
                                           size_t length);

/*
 * Registers a font file on a page for one role. The engine copies the bytes.
 * A regular, bold, italic or bold italic face draws the default font at that
 * weight and style; a style without its own face uses the nearest registered
 * one. A fallback face draws each character that the selected face has no
 * glyph for, in registration order. Returns ZIP_STATUS_INVALID_ARGUMENT when
 * the bytes do not parse.
 */
ZipStatus zip_engine_set_page_font(ZipEngine *engine,
                                   uint64_t page_id,
                                   ZipFontKind kind,
                                   const uint8_t *data,
                                   size_t length);

/*
 * Registers a font file on a page under a family name. The engine copies the
 * bytes. Each face inside a collection is registered under its own family name,
 * or under `family` when it is not empty. A page that names that family in
 * CSS draws with the face that matches the requested weight and style. Returns
 * ZIP_STATUS_INVALID_ARGUMENT when the bytes do not parse.
 */
ZipStatus zip_engine_set_page_font_family(ZipEngine *engine,
                                          uint64_t page_id,
                                          const char *family,
                                          const uint8_t *data,
                                          size_t length);

/*
 * Copies the pixels of the whole page: same layout and buffer rules as
 * zip_engine_copy_page_pixels, but the image is as tall as the page content
 * instead of the viewport, so the host can scroll it. The width stays the
 * viewport width and the height is capped at 16384 pixels.
 */
ZipStatus zip_engine_copy_page_full_pixels(ZipEngine *engine,
                                           uint64_t page_id,
                                           uint8_t *buffer,
                                           size_t capacity,
                                           uint32_t *out_width,
                                           uint32_t *out_height,
                                           size_t *out_length);

typedef struct ZipScreen {
    uint64_t id;
    int32_t left;
    int32_t top;
    uint32_t width;
    uint32_t height;
    int32_t avail_left;
    int32_t avail_top;
    uint32_t avail_width;
    uint32_t avail_height;
    uint8_t is_primary;
    uint8_t is_internal;
    float device_pixel_ratio;
    const char *label;
} ZipScreen;

typedef struct ZipWindowGeometry {
    uint64_t screen_id;
    int32_t left;
    int32_t top;
    uint32_t outer_width;
    uint32_t outer_height;
    uint32_t inner_width;
    uint32_t inner_height;
    uint8_t always_on_top;
    uint8_t present;
} ZipWindowGeometry;

/*
 * Stores the screen list of the host. Every page of the engine shares the
 * list; at most 64 screens are accepted. Labels are borrowed for the call.
 */
ZipStatus zip_engine_set_screens(ZipEngine *engine,
                                 const ZipScreen *screens,
                                 size_t count);

/*
 * Reads the window bounds that a page's scripts asked for. The `present` field
 * is 0 when the page has no bounds.
 */
ZipStatus zip_engine_page_window_geometry(ZipEngine *engine,
                                          uint64_t page_id,
                                          ZipWindowGeometry *out_geometry);

/*
 * Stores the real bounds of a page window, as the host window reports them.
 */
ZipStatus zip_engine_set_page_window_geometry(ZipEngine *engine,
                                              uint64_t page_id,
                                              const ZipWindowGeometry *geometry);

/*
 * Reads the app badge of a page. Writes 1 to *out_flag for the flag mode (a
 * dot) and 0 otherwise, and writes the numeric badge count to *out_count
 * (zero when there is none). The shell shows it on the Dock tile.
 */
ZipStatus zip_engine_page_badge(ZipEngine *engine,
                                uint64_t page_id,
                                uint8_t *out_flag,
                                uint64_t *out_count);

/*
 * Takes the next open EyeDropper color picker request of a page. Writes the
 * request identifier to *out_request_id, or 0 when the page has none. The host
 * answers it with zip_engine_complete_color_picker.
 */
ZipStatus zip_engine_next_color_picker_request(ZipEngine *engine,
                                               uint64_t page_id,
                                               uint64_t *out_request_id);

/*
 * Takes the next color picker request that the page dismissed because the
 * open() signal aborted. Writes the request identifier to *out_dismissed_id,
 * or 0 when the page has none.
 */
ZipStatus zip_engine_next_color_picker_dismissal(ZipEngine *engine,
                                                 uint64_t page_id,
                                                 uint64_t *out_dismissed_id);

/*
 * Completes one open color picker request. `hex` is the picked color as a
 * NUL-terminated "#rrggbb" string, or NULL when the user dismissed the
 * picker. Returns ZIP_STATUS_INVALID_ARGUMENT for a malformed color or a
 * request that is not open.
 */
ZipStatus zip_engine_complete_color_picker(ZipEngine *engine,
                                           uint64_t page_id,
                                           uint64_t request_id,
                                           const char *hex);

/*
 * Returns the message for the most recent failed call, or NULL. The pointer is
 * borrowed and valid only until the next call on the engine or destruction.
 */
const char *zip_engine_last_error(const ZipEngine *engine);

#ifdef __cplusplus
}
#endif

#endif /* ZIP_H */
