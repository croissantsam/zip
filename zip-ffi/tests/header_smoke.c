#include "zip.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures = 0;

static void check(int condition, const char *message) {
    if (!condition) {
        fprintf(stderr, "FAIL: %s\n", message);
        failures++;
    }
}

int main(void) {
    check(zip_abi_version() == ZIP_ABI_VERSION, "ABI version");

    ZipEngine *engine = zip_engine_create();
    check(engine != NULL, "engine creation");
    if (engine == NULL) {
        return 1;
    }

    uint64_t context = 0;
    check(zip_engine_create_context(engine, &context) == ZIP_STATUS_OK,
          "context creation");
    uint64_t page = 0;
    check(zip_engine_create_page(engine, context, 800, 600, &page) ==
              ZIP_STATUS_OK,
          "page creation");

    uint64_t navigation = 0;
    check(zip_engine_navigate(engine, page, "about:blank", &navigation) ==
              ZIP_STATUS_OK,
          "navigation");
    check(navigation != 0, "navigation identifier");

    ZipEventKind expected[] = {
        ZIP_EVENT_PAGE_CREATED,       ZIP_EVENT_NAVIGATION_STARTED,
        ZIP_EVENT_LIFECYCLE_CHANGED,  ZIP_EVENT_NAVIGATION_COMMITTED,
        ZIP_EVENT_LIFECYCLE_CHANGED,  ZIP_EVENT_LIFECYCLE_CHANGED,
        ZIP_EVENT_NAVIGATION_FINISHED,
    };
    size_t expected_count = sizeof(expected) / sizeof(expected[0]);
    size_t seen = 0;
    for (;;) {
        ZipEvent event;
        memset(&event, 0, sizeof(event));
        check(zip_engine_poll_event(engine, &event) == ZIP_STATUS_OK,
              "event poll");
        if (event.kind == ZIP_EVENT_NONE) {
            break;
        }
        if (seen < expected_count) {
            check(event.kind == expected[seen], "event order");
        } else {
            check(0, "too many events");
        }
        seen++;
    }
    check(seen == expected_count, "event count");

    ZipPageState state;
    memset(&state, 0, sizeof(state));
    check(zip_engine_page_state(engine, page, &state) == ZIP_STATUS_OK,
          "page state");
    check(state.lifecycle == ZIP_LIFECYCLE_COMPLETE, "complete lifecycle");
    check(state.viewport_width == 800 && state.viewport_height == 600,
          "viewport state");
    check(state.url_length == strlen("about:blank"), "url length");

    size_t length = 0;
    check(zip_engine_copy_page_url(engine, page, NULL, 0, &length) ==
              ZIP_STATUS_BUFFER_TOO_SMALL,
          "url size query");
    check(length == strlen("about:blank"), "url size value");
    char buffer[16];
    check(zip_engine_copy_page_url(engine, page, buffer, sizeof(buffer),
                                   &length) == ZIP_STATUS_OK,
          "url copy");
    check(strcmp(buffer, "about:blank") == 0, "url content");

    size_t title_length = 0;
    check(zip_engine_copy_page_title(engine, page, NULL, 0, &title_length) ==
              ZIP_STATUS_BUFFER_TOO_SMALL,
          "missing title query");
    check(title_length == 0, "missing title length");

    check(zip_engine_set_viewport(engine, page, 1024, 768) == ZIP_STATUS_OK,
          "viewport update");
    ZipEvent viewport_event;
    memset(&viewport_event, 0, sizeof(viewport_event));
    check(zip_engine_poll_event(engine, &viewport_event) == ZIP_STATUS_OK,
          "viewport event poll");
    check(viewport_event.kind == ZIP_EVENT_VIEWPORT_CHANGED,
          "viewport event kind");
    check(viewport_event.viewport_width == 1024 &&
              viewport_event.viewport_height == 768,
          "viewport event size");

    check(zip_engine_navigate(engine, page, "ftp://example.test/",
                              &navigation) == ZIP_STATUS_UNSUPPORTED_SCHEME,
          "unsupported scheme status");
    const char *message = zip_engine_last_error(engine);
    check(message != NULL && strstr(message, "unsupported URL scheme") != NULL,
          "error message");

    check(zip_engine_navigate(engine, page,
                              "data:text/html,<title>Smoke Title</title>",
                              &navigation) == ZIP_STATUS_OK,
          "title navigation");
    title_length = 0;
    check(zip_engine_copy_page_title(engine, page, NULL, 0, &title_length) ==
              ZIP_STATUS_BUFFER_TOO_SMALL,
          "title size query");
    check(title_length == strlen("Smoke Title"), "title size value");
    char title[32];
    check(zip_engine_copy_page_title(engine, page, title, sizeof(title),
                                     &title_length) == ZIP_STATUS_OK,
          "title copy");
    check(strcmp(title, "Smoke Title") == 0, "title content");

    uint32_t frame_width = 0;
    uint32_t frame_height = 0;
    size_t frame_length = 0;
    check(zip_engine_copy_page_pixels(engine, page, NULL, 0, &frame_width,
                                      &frame_height, &frame_length) ==
              ZIP_STATUS_BUFFER_TOO_SMALL,
          "pixels size query");
    check(frame_width == 1024 && frame_height == 768, "pixels size");
    check(frame_length == (size_t)1024 * 768 * 4, "pixels length");
    uint8_t *pixels = malloc(frame_length);
    check(pixels != NULL, "pixels allocation");
    if (pixels != NULL) {
        check(zip_engine_copy_page_pixels(engine, page, pixels, frame_length,
                                          &frame_width, &frame_height,
                                          &frame_length) == ZIP_STATUS_OK,
              "pixels copy");
        check(pixels[0] == 255 && pixels[1] == 255 && pixels[2] == 255 &&
                  pixels[3] == 255,
              "white canvas pixel");
        free(pixels);
    }

    uint32_t full_width = 0;
    uint32_t full_height = 0;
    size_t full_length = 0;
    check(zip_engine_copy_page_full_pixels(engine, page, NULL, 0, &full_width,
                                           &full_height, &full_length) ==
              ZIP_STATUS_BUFFER_TOO_SMALL,
          "full pixels size query");
    check(full_width == 1024 && full_height >= 768, "full pixels size");
    uint8_t invalid_font[] = {0, 1, 2};
    check(zip_engine_set_page_default_font(engine, page, invalid_font,
                                           sizeof(invalid_font)) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "bad default font status");
    check(zip_engine_set_page_default_font(engine, page, NULL, 0) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "empty default font status");
    check(zip_engine_set_page_font(engine, page, ZIP_FONT_BOLD, invalid_font,
                                   sizeof(invalid_font)) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "bad bold font status");
    check(zip_engine_set_page_font(engine, page, ZIP_FONT_FALLBACK, NULL, 0) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "empty fallback font status");
    check(zip_engine_set_page_font(engine, 0, ZIP_FONT_REGULAR, invalid_font,
                                   sizeof(invalid_font)) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "zero page font status");

    uint64_t picker = 1;
    check(zip_engine_next_color_picker_request(engine, page, &picker) ==
              ZIP_STATUS_OK &&
              picker == 0,
          "no pending color picker request");
    picker = 1;
    check(zip_engine_next_color_picker_dismissal(engine, page, &picker) ==
              ZIP_STATUS_OK &&
              picker == 0,
          "no pending color picker dismissal");
    check(zip_engine_complete_color_picker(engine, page, 0, "#ff0000") ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "zero picker request");
    check(zip_engine_complete_color_picker(engine, page, 1, "#ff0000") ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "unknown picker request");
    check(zip_engine_complete_color_picker(engine, page, 1, "red") ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "malformed picker color");
    check(zip_engine_next_color_picker_request(engine, 0, &picker) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "zero page picker request");

    ZipScreen screens[2];
    memset(screens, 0, sizeof(screens));
    screens[0].id = 1;
    screens[0].width = 1024;
    screens[0].height = 768;
    screens[0].avail_width = 1024;
    screens[0].avail_height = 768;
    screens[0].is_primary = 1;
    screens[0].device_pixel_ratio = 1.0f;
    screens[0].label = "Screen 1";
    screens[1].id = 2;
    screens[1].left = 1024;
    screens[1].avail_left = 1024;
    screens[1].width = 1024;
    screens[1].height = 768;
    screens[1].avail_width = 1024;
    screens[1].avail_height = 768;
    screens[1].device_pixel_ratio = 1.0f;
    screens[1].label = "Screen 2";
    check(zip_engine_set_screens(engine, screens, 2) == ZIP_STATUS_OK,
          "set screens");
    check(zip_engine_set_screens(engine, NULL, 1) == ZIP_STATUS_NULL_POINTER,
          "null screens");
    check(zip_engine_set_screens(engine, screens, 65) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "too many screens");

    ZipWindowGeometry geometry;
    memset(&geometry, 0, sizeof(geometry));
    check(zip_engine_page_window_geometry(engine, page, &geometry) ==
              ZIP_STATUS_OK &&
              geometry.present == 0,
          "empty window geometry");
    geometry.screen_id = 1;
    geometry.left = 10;
    geometry.top = 20;
    geometry.outer_width = 800;
    geometry.outer_height = 600;
    geometry.inner_width = 800;
    geometry.inner_height = 560;
    geometry.present = 1;
    check(zip_engine_set_page_window_geometry(engine, page, &geometry) ==
              ZIP_STATUS_OK,
          "set window geometry");
    memset(&geometry, 0, sizeof(geometry));
    check(zip_engine_page_window_geometry(engine, page, &geometry) ==
              ZIP_STATUS_OK &&
              geometry.present == 1 && geometry.left == 10 &&
              geometry.top == 20 && geometry.outer_width == 800 &&
              geometry.inner_height == 560,
          "read window geometry");
    check(zip_engine_page_window_geometry(engine, 0, &geometry) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "zero page window geometry");
    check(zip_engine_set_page_window_geometry(engine, page, NULL) ==
              ZIP_STATUS_NULL_POINTER,
          "null window geometry");

    uint8_t badge_flag = 1;
    uint64_t badge_count = 1;
    check(zip_engine_page_badge(engine, page, &badge_flag, &badge_count) ==
              ZIP_STATUS_OK &&
              badge_flag == 0 && badge_count == 0,
          "empty page badge");
    check(zip_engine_page_badge(engine, page, NULL, &badge_count) ==
              ZIP_STATUS_NULL_POINTER,
          "null badge flag");
    check(zip_engine_page_badge(engine, 0, &badge_flag, &badge_count) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "zero page badge");

    check(zip_engine_close_page(engine, 0) == ZIP_STATUS_INVALID_ARGUMENT,
          "zero page identifier");
    char invalid_utf8[] = {'a', 'n', (char)0x80, '\0'};
    check(zip_engine_navigate(engine, page, invalid_utf8, &navigation) ==
              ZIP_STATUS_INVALID_ARGUMENT,
          "invalid UTF-8");

    check(zip_engine_close_context(engine, context) == ZIP_STATUS_OK,
          "context close");
    check(zip_engine_page_state(engine, page, &state) ==
              ZIP_STATUS_UNKNOWN_PAGE,
          "closed page state");

    zip_engine_destroy(engine);

    if (failures != 0) {
        fprintf(stderr, "%d C ABI check(s) failed\n", failures);
    }
    return failures == 0 ? 0 : 2;
}
