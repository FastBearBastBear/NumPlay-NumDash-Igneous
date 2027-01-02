/* "My levels" list and the level editor, laid out like Geometry Dash's
 * editor: grid view on top, build/edit/delete modes and an object palette
 * in the bottom panel. */
#include "app.h"
#include "ui.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include "../../common/np_text.h"

enum { MODE_BUILD, MODE_EDIT, MODE_DELETE };
enum { UNDO_ADD, UNDO_REMOVE, UNDO_XF };
typedef struct { uint8_t op; uint16_t index; LObj obj; } Undo;
#define UNDO_N 32
#define PAGE_ITEMS 12
/* Saw/blade hazards are added to the generated editor palette below. */
#define PALETTE_MAX (EDITOR_TYPES + 28)
static const uint16_t palette_sawblade_types[] = {
  OT_SAW_BIG, OT_SAW_MED, OT_SAW_SMALL,
  OT_BLADE_BIG, OT_BLADE_MED, OT_BLADE_SMALL,
  OT_OBLADE_BIG, OT_OBLADE_MED,
  OT_GEAR_L, OT_GEAR_M, OT_GEAR_S,
  OT_WHEEL_L, OT_WHEEL_M, OT_WHEEL_S, OT_SPIKEWHEEL,
  OT_CARTWHEEL_L, OT_CARTWHEEL_M, OT_CARTWHEEL_S,
  OT_COGSAW_L, OT_COGSAW_M, OT_COGSAW_S,
  OT_DARKBLADE_L, OT_DARKBLADE_M, OT_SCYTHE,
#if ND_EXTRA_LEVELS
  OT_OBLADE_SMALL, OT_LIGHT_BLADE_L, OT_LIGHT_BLADE_M, OT_LIGHT_BLADE_S
#endif
};
static uint16_t palette_types[PALETTE_MAX];
static unsigned palette_count;
static unsigned palette_pages(void) { return (palette_count + PAGE_ITEMS - 1) / PAGE_ITEMS; }
static bool palette_invisible(unsigned type) {
  return type == OT_INVIS_SQUARE || type == OT_INVIS_SLAB || type == OT_INVIS_SPIKE ||
         type == OT_INVIS_SPIKE_S || type == OT_ISPIKE_TINY || type == OT_ISPIKE_HALF;
}
static bool palette_fake(unsigned type) {
  return type == OT_FAKE_SPIKE || type == OT_FAKE_SPIKE_H || type == OT_FAKE_SPIKE_S;
}
/* More Deco Blocks contains decorative blocksets and other decoration.
   Original NumDash objects without hitboxes, plus the coin, are kept available
   but grouped at the very end of the palette in their original relative order. */
static bool palette_original_tail_object(unsigned type) {
  /* Inset brick/stone pieces are optional blockset decoration, not part of
     the always-visible original no-hitbox tail group. */
  if (type == OT_BRICK_IN || type == OT_STONE_IN) return false;
  return type <= OT_TOUCH &&
         (objdefs[type].hit == HIT_NONE || type == OT_COIN);
}
static bool palette_original_blockset_decoration(unsigned type) {
  return type >= OT_BLACK_T && type <= OT_METAL_SLAB2;
}
static bool palette_deco_block(unsigned type) {
  /* These two inset block pieces belong in the optional decoration group. */
  if (type == OT_BRICK_IN || type == OT_STONE_IN) return true;
  /* Grid slopes are functional base tiles, not optional deco blocks. */
  if (type == OT_GRID_SLOPE || type == OT_GRID_WSLOPE || type == OT_BLOCK_WSLOPE) return false;
  for (unsigned i = 0; i < sizeof(palette_sawblade_types) / sizeof(palette_sawblade_types[0]); i++)
    if (type == palette_sawblade_types[i])
      return objdefs[type].hit == HIT_NONE;
  if (palette_invisible(type) || palette_fake(type)) return false;
  if (type <= OT_TOUCH && !palette_original_blockset_decoration(type)) return false;
  return objdefs[type].special == SP_NONE;
}
static void palette_append(unsigned type) {
  /* Categories can overlap (for example, an invisible object may also have
     no hitbox). Keep the palette unique and never write past its fixed array. */
  for (unsigned i = 0; i < palette_count; i++)
    if (palette_types[i] == type) return;
  if (palette_count < PALETTE_MAX)
    palette_types[palette_count++] = (uint16_t)type;
}
static void palette_rebuild(void) {
  palette_count = 0;
  for (unsigned i = 0; i < EDITOR_TYPES; i++) {
    unsigned type = editor_types[i];
    if (palette_original_tail_object(type)) continue;
    if (palette_invisible(type) || palette_fake(type)) continue;
    /* Slopes are grouped after the saw/blade hazards instead of their
       original positions in the base object list. */
    if (type == OT_GRID_SLOPE || type == OT_GRID_WSLOPE || type == OT_BLOCK_WSLOPE) continue;
    if (!progress.more_deco_blocks && palette_deco_block(type)) continue;
    palette_append(type);
    /* Keep every saw/blade hazard immediately after Mirror OFF. */
    if (type == OT_MIRROR_OFF) {
      for (unsigned j = 0; j < sizeof(palette_sawblade_types) / sizeof(palette_sawblade_types[0]); j++) {
        unsigned saw_type = palette_sawblade_types[j];
        /* Keep only the three standard saw sizes and the two transparent
           outline saws in the base palette. Every other saw/blade variant
           is optional decoration, regardless of its collision properties. */
        bool core_saw = saw_type == OT_SAW_BIG || saw_type == OT_SAW_MED ||
                        saw_type == OT_SAW_SMALL || saw_type == OT_OBLADE_BIG ||
                        saw_type == OT_OBLADE_MED;
        if (progress.more_deco_blocks || core_saw)
          palette_append(saw_type);
      }
      palette_append(OT_GRID_SLOPE);
      palette_append(OT_GRID_WSLOPE);
      palette_append(OT_BLOCK_WSLOPE);
    }
  }
  for (unsigned i = 0; i < EDITOR_TYPES; i++)
    if (palette_invisible(editor_types[i])) palette_append(editor_types[i]);
  for (unsigned i = 0; i < EDITOR_TYPES; i++)
    if (palette_fake(editor_types[i])) palette_append(editor_types[i]);
  /* Keep the original no-hitbox objects and coin as the final group. */
  for (unsigned i = 0; i < EDITOR_TYPES; i++)
    if (palette_original_tail_object(editor_types[i]))
      palette_append(editor_types[i]);
}
static int palette_index(unsigned type) {
  for (unsigned i = 0; i < palette_count; i++) if (palette_types[i] == type) return (int)i;
  return 0;
}

static Level edit_level;
static CustomMeta meta;
static unsigned count;
static Undo undo[UNDO_N], redo[UNDO_N];
static int undo_len, redo_len;
static SceneOpts opts;
static bool settings_open;
static bool view_only;
static bool animated_colors;
static int settings_sel, clear_armed, reset_armed;
static bool save_confirm_open;
static int save_confirm_sel, save_confirm_action;
static bool storage_full;
static bool level_content_dirty;
static bool mouse_left_was_down, mouse_right_was_down, mouse_ui_press;
static uint32_t mouse_left_started;
static int mouse_last_x, mouse_last_y, mouse_last_cell_x = -1, mouse_last_cell_y = -1;

static bool page_warning_open;
static int page_warning_sel = 1;
static int page_warning_return_page;
static int page_warning_target_page;
static const char *const slot_names[CUSTOM_SLOTS] = {T("MY LEVEL 1"), T("MY LEVEL 2"), T("MY LEVEL 3"), T("MY LEVEL 4"), T("MY LEVEL 5"), T("MY LEVEL 6"), T("MY LEVEL 7"), T("MY LEVEL 8"), T("MY LEVEL 9"), T("MY LEVEL 10"), T("MY LEVEL 11"), T("MY LEVEL 12"), T("MY LEVEL 13"), T("MY LEVEL 14"), T("MY LEVEL 15"), T("MY LEVEL 16"), T("LIST PLACE 1"), T("LIST PLACE 2"), T("LIST PLACE 3"), T("LIST PLACE 4"), T("LIST PLACE 5"), T("LIST PLACE 6"), T("LIST PLACE 7"), T("LIST PLACE 8"), T("LIST PLACE 9"), T("LIST PLACE 10")};

/* The browser Run Port supplies both curated lists at launch. These buffers are
   transient: they never consume calculator save slots or overwrite local data. */
static LObj runport_top10_objs[2][10][CUSTOM_MAX];
static CustomMeta runport_top10_meta[2][10];
static char runport_top10_names[2][10][64];
static bool runport_top10_ready[2][10];

bool editor_set_top10_level(unsigned list, unsigned position, const uint8_t *bytes, size_t len, const char *name) {
  if (list > 1 || position >= 10) return false;
  CustomMeta decoded = {0};
  runport_top10_ready[list][position] = false;
  if (!bytes || !len || !custom_decode(bytes, len, runport_top10_objs[list][position], CUSTOM_MAX, &decoded)) {
    memset(&runport_top10_meta[list][position], 0, sizeof(CustomMeta));
    runport_top10_names[list][position][0] = 0;
    return false;
  }
  runport_top10_meta[list][position] = decoded;
  size_t n = name ? strlen(name) : 0;
  if (n >= sizeof(runport_top10_names[list][position])) n = sizeof(runport_top10_names[list][position]) - 1;
  if (n) memcpy(runport_top10_names[list][position], name, n);
  runport_top10_names[list][position][n] = 0;
  runport_top10_ready[list][position] = decoded.exists && decoded.count > 0;
  custom_meta[16 + position] = decoded;
  return runport_top10_ready[list][position];
}
static unsigned creator_top10_list(void) { return app.creator_page == 3 ? 1u : 0u; }
static const CustomMeta *creator_slot_meta(int slot) {
  if (slot >= 16 && slot < 26 && app.creator_page >= 2)
    return &runport_top10_meta[creator_top10_list()][slot - 16];
  return &custom_meta[slot];
}
static const char *creator_slot_name(int slot) {
  if (slot >= 16 && slot < 26) {
    unsigned list = creator_top10_list(), pos = (unsigned)(slot - 16);
    if (runport_top10_ready[list][pos] && runport_top10_names[list][pos][0]) return runport_top10_names[list][pos];
  }
  return slot_names[slot];
}

static const char *const theme_names[THEME_STATIC_COUNT] = {
  T("BLUE"), T("PINK"), T("GREEN"), T("RED"), T("OCEAN"), T("PURPLE"), T("CLASSIC VIOLET"),
  T("LIME"), T("PLUM"), T("ORANGE"), T("WHITE"), T("BLACK"), T("BROWN"), T("MAROON"), T("TEAL"),
  T("GRAY"), T("YELLOW"), T("LIGHT BLUE"), T("DARK YELLOW"), T("RUBY"), T("INDIGO"),
  T("SCARLET"), T("VIOLET"), T("MINT"), T("GOLD"), T("LIGHT GRAY"), T("DARK GRAY"), T("MAGENTA"), T("TANGERINE"), T("CHARTREUSE"), T("RUBY RED"), T("HONEY"), T("ELECTRIC"),
  T("LIGHT BLUE"), T("LIGHT PINK"), T("LIGHT GREEN"), T("LIGHT RED"), T("LIGHT OCEAN"), T("LIGHT PURPLE"),
  T("LIGHT CLASSIC VIOLET"), T("LIGHT LIME"), T("LIGHT PLUM"), T("LIGHT ORANGE"), T("LIGHT WHITE"),
  T("LIGHT BLACK"), T("LIGHT BROWN"), T("LIGHT MAROON"), T("LIGHT TEAL"), T("LIGHT GRAY"), T("LIGHT YELLOW"),
  T("PALE BLUE"), T("PALE DARK YELLOW"), T("LIGHT RUBY"), T("LIGHT INDIGO"), T("LIGHT SCARLET"),
  T("LIGHT VIOLET"), T("LIGHT MINT"), T("LIGHT GOLD"), T("PALE LIGHT GRAY"), T("PALE DARK GRAY"), T("LIGHT MAGENTA"),
  T("LIGHT TANGERINE"), T("LIGHT CHARTREUSE"), T("LIGHT RUBY RED"), T("LIGHT HONEY"), T("LIGHT ELECTRIC"),
  T("DARK BLUE"), T("DARK PINK"), T("DARK GREEN"), T("DARK RED"), T("DARK OCEAN"), T("DARK PURPLE"),
  T("DARK CLASSIC VIOLET"), T("DARK LIME"), T("DARK PLUM"), T("DARK ORANGE"), T("DARK WHITE"),
  T("DARK BLACK"), T("DARK BROWN"), T("DARK MAROON"), T("DARK TEAL"), T("DARK GRAY"), T("DARK YELLOW"),
  T("DARK LIGHT BLUE"), T("DARK DARK YELLOW"), T("DARK RUBY"), T("DARK INDIGO"), T("DARK SCARLET"),
  T("DARK VIOLET"), T("DARK MINT"), T("DARK GOLD"), T("DARK LIGHT GRAY"), T("DARK DARK GRAY"),
  T("DARK MAGENTA"), T("DARK TANGERINE"), T("DARK CHARTREUSE"),
  T("DARK RUBY RED"), T("DARK HONEY"), T("DARK ELECTRIC")
};
/* Additional custom-level background and ground pairs. The original nine
 * themes continue to use the colours from the corresponding built-in levels. */
static const uint8_t extra_theme_bg[24][3] = {
  {255, 128, 0}, {235, 235, 235}, {0, 0, 0},
  {120, 72, 40}, {128, 0, 32}, {0, 128, 128},
  {112, 116, 126}, {255, 210, 0}, {105, 190, 255},
  {190, 140, 0}, {190, 35, 75}, {75, 55, 160},
  {220, 35, 35}, {105, 65, 190}, {90, 210, 165},
  {230, 155, 25}, {190, 195, 205}, {65, 70, 82}, {220, 35, 190},
  {235, 70, 25}, {135, 190, 25}, {225, 25, 45}, {242, 142, 12}, {195, 200, 12}
};
static const uint8_t extra_theme_g1[24][3] = {
  {165, 70, 0}, {145, 145, 145}, {42, 42, 42},
  {72, 42, 24}, {72, 0, 18}, {0, 72, 72},
  {55, 58, 68}, {175, 135, 0}, {40, 105, 170},
  {105, 75, 0}, {100, 15, 40}, {35, 25, 85},
  {110, 12, 15}, {45, 25, 95}, {35, 115, 85},
  {125, 75, 8}, {95, 100, 110}, {28, 30, 38}, {105, 12, 92},
  {115, 30, 8}, {65, 105, 8}, {115, 8, 20}, {130, 70, 4}, {90, 110, 4}
};

static void theme_colors(unsigned theme, uint8_t bg[3], uint8_t g1[3]) {
  if (theme < 9) {
    const LevelDef *d = &level_defs[theme];
    memcpy(bg, d->bg, 3);
    memcpy(g1, d->g1, 3);
  } else if (theme < 33) {
    unsigned i = theme - 9;
    memcpy(bg, extra_theme_bg[i], 3);
    memcpy(g1, extra_theme_g1[i], 3);
  } else if (theme < 66) {
    /* Light variants blend the corresponding original theme toward white
       by 30%, keeping them clearly lighter without washing them out. */
    unsigned base = theme - 33;
    theme_colors(base, bg, g1);
    for (int c = 0; c < 3; c++) {
      bg[c] = (uint8_t)(bg[c] + (255 - bg[c]) * 30 / 100);
      g1[c] = (uint8_t)(g1[c] + (255 - g1[c]) * 30 / 100);
    }
  } else {
    /* Dark variants blend each original theme 30% toward black. */
    unsigned base = theme - 66;
    theme_colors(base, bg, g1);
    for (int c = 0; c < 3; c++) {
      bg[c] = (uint8_t)(bg[c] * 70 / 100);
      g1[c] = (uint8_t)(g1[c] * 70 / 100);
    }
  }
}
/* Animated themes: each colour family and sequence has five speeds.
 * BlackRainbow alternates black and every colour in the normal rainbow;
 * Dark BlackRainbow does the same with the dark palette. */
static const uint8_t special_seq[10][17] = {
  {11, 0, 11, 3}, {11, 2, 11, 32}, {0, 3}, {2, 32},
  {3, 9, 16, 2, 17, 0, 6, 1},
  {69, 75, 82, 68, 83, 66, 72, 67},
  {36, 42, 49, 35, 50, 33, 39, 34},
  {11, 10},
  {11, 3, 11, 9, 11, 16, 11, 2, 11, 17, 11, 0, 11, 6, 11, 1, 11},
  {77, 69, 77, 75, 77, 82, 77, 68, 77, 83, 77, 66, 77, 72, 77, 67, 77}
};
static const uint8_t special_len[10] = {4, 4, 2, 2, 8, 8, 8, 2, 17, 17};
static const char *const special_names[10] = {
  "BLUEBLACKRED", "SHOCK", "BLUERED", "GREENELECTRIC",
  "RAINBOW", "DARK RAINBOW", "PALE RAINBOW", "BLACK WHITE",
  "BLACKRAINBOW", "DARK BLACKRAINBOW"
};

static void theme_animation(Level *L, unsigned theme) {
  unsigned family = 0, speed = 0, seq = 0;
  if (theme < THEME_STATIC_COUNT) return;
  L->anim_speed = 0;
  if (theme < THEME_STATIC_COUNT + THEME_FAMILY_ANIM_COUNT) {
    unsigned k = theme - THEME_STATIC_COUNT;
    family = k / 5; speed = k % 5;
    L->anim_count = 3;
    theme_colors(family, L->anim_bg[0], L->anim_g1[0]);
    theme_colors(family + 33, L->anim_bg[1], L->anim_g1[1]);
    theme_colors(family + 66, L->anim_bg[2], L->anim_g1[2]);
  } else {
    unsigned k = theme - THEME_STATIC_COUNT - THEME_FAMILY_ANIM_COUNT;
    seq = k / 5; speed = k % 5;
    L->anim_count = special_len[seq];
    for (unsigned i = 0; i < L->anim_count; i++)
      theme_colors(special_seq[seq][i], L->anim_bg[i], L->anim_g1[i]);
  }
  L->anim_speed = (uint8_t)speed;
  memcpy(L->colors[CH_BG], L->anim_bg[0], 3);
  memcpy(L->colors[CH_G1], L->anim_g1[0], 3);
}

static const char *theme_label(unsigned theme) {
  static char label[40];
  static const char *const speeds[5] = {"SLOW", "MODERATE", "FAST", "FASTER", "FASTEST"};
  if (theme < THEME_STATIC_COUNT) return theme_names[theme];
  if (theme < THEME_STATIC_COUNT + THEME_FAMILY_ANIM_COUNT) {
    unsigned k = theme - THEME_STATIC_COUNT;
    strcpy(label, theme_names[k / 5]);
    strcat(label, " "); strcat(label, speeds[k % 5]);
    return label;
  }
  unsigned k = theme - THEME_STATIC_COUNT - THEME_FAMILY_ANIM_COUNT;
  strcpy(label, special_names[k / 5]);
  strcat(label, " "); strcat(label, speeds[k % 5]);
  return label;
}

static int clampi(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }

/* Convert SDL's logical screen coordinates back through the same 2/3 scale
   and camera transform used by wx_to_sx()/wy_to_sy() when drawing the editor. */
static void editor_mouse_cell(int mx, int my, int *cell_x, int *cell_y) {
  float world_x = app.edit_cam_x + (float)mx * 1.5f;
  float world_y = app.edit_cam_y + (240.0f - (float)my) * 1.5f - GROUND_OFFSET;
  if (cell_x) *cell_x = clampi((int)floorf(world_x / 30.0f), 0, 2100);
  if (cell_y) *cell_y = clampi((int)floorf(world_y / 30.0f), 0, 39);
}

/* Editor order: Normal, Fast, Faster, Fastest, Slow. The stored values
   remain compatible with existing custom levels. */
static const uint8_t start_speed_order[5] = {1, 2, 3, 4, 0};
static unsigned start_speed_position(unsigned speed) {
  for (unsigned i = 0; i < 5; i++) if (start_speed_order[i] == speed) return i;
  return 0;
}

static LObj published_level_objs[CUSTOM_MAX];
static char published_level_name[64];

static float snapshot_camera_x, snapshot_camera_y;

bool editor_snapshot_prepare(const uint8_t *bytes, size_t len, const char *name, unsigned camera_x, unsigned camera_y) {
  if (camera_x > 2100 || camera_y > 39 || !editor_load_published(bytes, len, &app.L, name)) return false;
  snapshot_camera_x = 15.0f + (float)camera_x * 30.0f;
  snapshot_camera_y = (float)camera_y * 30.0f;
  memset(&app.g, 0, sizeof(app.g));
  app.g.L = &app.L;
  app.g.cam_x = app.g.ground_x = app.g.bg_x = snapshot_camera_x;
  app.g.cam_y = snapshot_camera_y;
  app.g.dead = true;
  for (int channel = 0; channel < CH_COUNT; channel++)
    memcpy(app.g.ch[channel].cur, app.L.colors[channel], 3);
  memset(&opts, 0, sizeof(opts));
  opts.p1 = app_p1();
  opts.p2 = app_p2();
  opts.hide_player = true;
  opts.time = app.t;
  scene_prepare(&app.g, &opts);
  return true;
}

void editor_snapshot_frame(float dt) {
  (void)dt;
  app.g.cam_x = app.g.ground_x = app.g.bg_x = snapshot_camera_x;
  app.g.cam_y = snapshot_camera_y;
  opts.time = app.t;
  scene_prepare(&app.g, &opts);
}

bool editor_load_published(const uint8_t *bytes, size_t len, Level *L, const char *name) {
  CustomMeta m = {0};
  if (!bytes || !L || !custom_decode(bytes, len, published_level_objs, CUSTOM_MAX, &m)) return false;
  size_t name_len = name ? strlen(name) : 0;
  if (name_len >= sizeof(published_level_name)) name_len = sizeof(published_level_name) - 1;
  if (name_len) memcpy(published_level_name, name, name_len);
  published_level_name[name_len] = 0;
  memset(L, 0, sizeof(*L));
  L->name = published_level_name;
  uint8_t bg[3], g1[3];
  unsigned theme = m.theme < THEME_COUNT ? m.theme : 0;
  theme_colors(theme < THEME_STATIC_COUNT ? theme : 0, bg, g1);
  unsigned end = m.count ? published_level_objs[m.count - 1].x + 300u : 0;
  if (end < 900) end = 900;
  if (end > 64000) end = 64000;
  L->end_x = (uint16_t)end;
  L->wall_x = (uint16_t)end;
  memcpy(L->colors[CH_BG], bg, 3);
  memcpy(L->colors[CH_G1], g1, 3);
  if (theme >= THEME_STATIC_COUNT) theme_animation(L, theme);
  memset(L->colors[CH_LINE], 255, 3);
  memset(L->colors[CH_OBJ], 255, 3);
  L->bpm = 120;
  L->stars = m.stars_enabled ? m.stars : 0;
  L->start_mode = (m.flags & 7) <= MODE_SWING ? (m.flags & 7) : MODE_CUBE;
  L->start_mini = (m.flags >> 3) & 1;
  L->start_dual = (m.flags >> 4) & 1;
  L->start_speed = (m.flags >> 5) & 7;
  level_load_flat(L, published_level_objs, m.count);
  return level_valid(L);
}

static void fill_level(Level *L, int slot, const CustomMeta *m, unsigned n) {
  memset(L, 0, sizeof(*L));
  uint8_t bg[3], g1[3];
  unsigned theme = m->theme < THEME_COUNT ? m->theme : 0;
  theme_colors(theme < THEME_STATIC_COUNT ? theme : 0, bg, g1);
  L->name = slot >= 16 ? creator_slot_name(slot) : slot_names[slot];
  unsigned end = n ? level_objs[n - 1].x + 300u : 0;
  if (end < 900) end = 900;
  if (end > 64000) end = 64000;
  L->end_x = (uint16_t)end;
  L->wall_x = (uint16_t)end;
  memcpy(L->colors[CH_BG], bg, 3);
  memcpy(L->colors[CH_G1], g1, 3);
  if (theme >= THEME_STATIC_COUNT) theme_animation(L, theme);
  memset(L->colors[CH_LINE], 255, 3);
  memset(L->colors[CH_OBJ], 255, 3);
  L->bpm = 120;
  bool remote_top10 = slot >= 16 && app.creator_page >= 2;
  L->stars = remote_top10 ? m->stars :
             ((progress.custom_official_mask & (1u << slot)) ? progress.custom_official_stars[slot] :
              (m->stars_enabled ? m->stars : 0));
  L->start_mode = (m->flags & 7) <= MODE_SWING ? (m->flags & 7) : MODE_CUBE;
  L->start_mini = (m->flags >> 3) & 1;
  L->start_dual = (m->flags >> 4) & 1;
  L->start_speed = (m->flags >> 5) & 7;
  level_load_flat(L, level_objs, n);
}

bool editor_load_slot(int slot, Level *L) {
  if (slot < 0 || slot >= CUSTOM_SLOTS) return false;
  if (slot >= 16 && app.creator_page >= 2) {
    unsigned list = creator_top10_list(), pos = (unsigned)(slot - 16);
    if (!runport_top10_ready[list][pos]) return false;
    count = runport_top10_meta[list][pos].count;
    meta = runport_top10_meta[list][pos];
    memcpy(level_objs, runport_top10_objs[list][pos], count * sizeof(LObj));
    fill_level(L, slot, &meta, count);
    return level_valid(L);
  }
  if (!app.testing) {
    CustomMeta m = {0};
    count = 0;
    if (save_read_custom(slot, level_objs, CUSTOM_MAX, &m)) count = m.count;
    else m = custom_meta[slot];
    meta = m;
    if (meta.theme >= THEME_COUNT) meta.theme = 0;
    /* New custom levels begin at Normal speed; existing saved settings stay intact. */
    if (!meta.exists) meta.flags = (uint8_t)((meta.flags & 0x1f) | (1u << 5));
  }
  fill_level(L, slot, &meta, count);
  return level_valid(L) || count == 0;
}

static bool save_level(void) {
  /* View-only slots must never be rewritten, even through an automatic flush. */
  if (view_only) { app.dirty = false; return true; }
  bool changed = level_content_dirty;
  meta.count = (uint16_t)count;
  fill_level(&edit_level, app.slot, &meta, count);
  meta.end_x = edit_level.end_x;
  meta.exists = true;
  bool ok = save_write_custom(app.slot, level_objs, count, &meta);
  storage_full = !ok;
  if (ok) {
    custom_meta[app.slot] = meta;
    app.dirty = false;
    level_content_dirty = false;
    if (changed) {
      /* A saved edit invalidates the official rating as well as completion.
         Opening the editor and leaving without edits leaves both untouched. */
      progress_set_official_rating(&progress, (unsigned)app.slot, 0);
      fill_level(&edit_level, app.slot, &meta, count);
      LevelStat *s = &progress.lv[LEVEL_COUNT + app.slot];
      s->normal = s->practice = 0;
      save_write_progress(&progress);
    }
  }
  return ok;
}

unsigned editor_object_count(void) { return count; }

static bool keys_open; /* the key guide (see below) */
static bool attempts_open;
static unsigned attempts_page;
static int creator_top_return_row[2];
static bool keys_tick(void);

void editor_flush(void) {
  if (!view_only && app.dirty) save_level();
}

void editor_open(int slot) {
  /* Establish read-only state before loading or exposing any save path. */
  /* Cherri mode intentionally lets the curated Top 10 be edited.
     Saving a changed Cherri level follows the existing silver-rating path. */
  view_only = (slot >= 16 && !(progress.options & OPT_CHERRI)) ||
              (slot >= 0 && slot < 16 &&
               (progress.custom_official_mask & (1u << slot)) != 0);
  /* A previous slot's failed save must not leave the next editor session red. */
  storage_full = false;
  if (!app.testing) {
    app.creator_page = slot < 16 ? slot / 8 : (app.creator_page == 3 ? 3 : 2);
    editor_load_slot(slot, &edit_level);
    app.cur_x = 7;
    app.cur_y = 0;
    app.edit_cam_x = 0;
    app.edit_cam_y = 0;
    app.brush = 0;
    palette_rebuild();
    app.rotate = 0;
    app.edit_mode = MODE_BUILD;
    app.edit_page = 0;
    undo_len = redo_len = 0;
    app.dirty = false;
    level_content_dirty = false;
  }
  app.testing = false;
  settings_open = false;
  keys_open = !(progress.options & OPT_KEYS_SEEN); /* the first time: which key does what */
  fx_reset();
  fill_level(&edit_level, slot, &meta, count);
  if (view_only) { app.dirty = false; keys_open = false; settings_open = false; }
}

/* ------------------------------------------------------------ editing */

static int brush_type(void) { return palette_types[clampi(app.brush, 0, (int)palette_count - 1)]; }

static void cell_offset(int type, int rot, int *ox, int *oy) {
  /* Wide slopes span two 30-unit grid cells along their local X axis.
     Offset their centre by half a cell along that axis so the long edge
     stays on the grid when the object is turned. */
  if (type == OT_GRID_WSLOPE || type == OT_BLOCK_WSLOPE) {
    switch (rot & 3) {
      case 1: *ox = 0; *oy = -15; break;
      case 2: *ox = -15; *oy = 0; break;
      case 3: *ox = 0; *oy = 15; break;
      default: *ox = 15; *oy = 0; break;
    }
    return;
  }
  int dy = objdefs[type].editor_dy;
  switch (rot & 3) {
    case 1: *ox = dy; *oy = 0; break;
    case 2: *ox = 0; *oy = -dy; break;
    case 3: *ox = -dy; *oy = 0; break;
    default: *ox = 0; *oy = dy; break;
  }
}

static unsigned lower_bound(int x) {
  unsigned a = 0, b = count;
  while (a < b) {
    unsigned m = (a + b) / 2;
    if (level_objs[m].x < x) a = m + 1; else b = m;
  }
  return a;
}

static int find_in_cell(int col, int row, int from_end) {
  int x0 = col * 30, y0 = row * 30;
  unsigned i = lower_bound(x0);
  int found = -1;
  for (; i < count && level_objs[i].x < x0 + 30; i++)
    if (level_objs[i].y >= y0 && level_objs[i].y < y0 + 30) {
      found = (int)i;
      if (!from_end) break;
    }
  return found;
}

static void push_undo(int op, unsigned index, LObj o) {
  redo_len = 0;
  if (undo_len == UNDO_N) { memmove(undo, undo + 1, sizeof(Undo) * (UNDO_N - 1)); undo_len--; }
  undo[undo_len++] = (Undo){(uint8_t)op, (uint16_t)index, o};
}

static void remove_at(unsigned i) {
  memmove(level_objs + i, level_objs + i + 1, (count - i - 1) * sizeof(LObj));
  count--;
}
static unsigned insert_obj(LObj o) {
  unsigned i = count;
  while (i && level_objs[i - 1].x > o.x) { level_objs[i] = level_objs[i - 1]; i--; }
  level_objs[i] = o;
  count++;
  return i;
}

static void edited(void) {
  if (view_only) return;
  app.dirty = true;
  level_content_dirty = true;
  fill_level(&edit_level, app.slot, &meta, count);
}

enum { CONFIRM_LEAVE, CONFIRM_PLAY };

static void discard_unsaved_level(void) {
  CustomMeta saved = {0};
  count = 0;
  if (save_read_custom(app.slot, level_objs, CUSTOM_MAX, &saved))
    count = saved.count;
  else
    saved = custom_meta[app.slot];
  meta = saved;
  fill_level(&edit_level, app.slot, &meta, count);
  app.dirty = false;
  level_content_dirty = false;
  undo_len = redo_len = 0;
}

static void continue_after_save_choice(bool save) {
  int action = save_confirm_action;
  if (save) {
    if (!save_level()) {
      app_notice(T("SAVE FAILED - STORAGE FULL"));
      return;
    }
  } else {
    discard_unsaved_level();
  }
  save_confirm_open = false;
  if (action == CONFIRM_PLAY) {
    app.testing = true;
    app.level = LEVEL_COUNT + app.slot;
    app.practice = false;
    app_go(SCR_PLAY);
  } else {
    app.testing = false;
    app_go(SCR_CREATOR);
  }
}

static void save_confirm_tick(void) {
  if (app_hit(K_BACK)) {
    save_confirm_open = false;
    return;
  }
  if (app_hit(K_LEFT | K_UP)) save_confirm_sel = (save_confirm_sel + 2) % 3;
  if (app_hit(K_RIGHT | K_DOWN)) save_confirm_sel = (save_confirm_sel + 1) % 3;
  if (!app_accept()) return;
  if (save_confirm_sel == 0) continue_after_save_choice(true);
  else if (save_confirm_sel == 1) continue_after_save_choice(false);
  else save_confirm_open = false;
}

static void save_confirm_draw(void) {
  ui_dim(150);
  ui_window_brown(18, 62, 284, 124);
  ui_title(FONT_BIG, 160, 82, T("SAVE CHANGES?"));
  ui_title(FONT_SMALL, 160, 106, T("THIS LEVEL HAS UNSAVED CHANGES"));
  ui_text_button(104, 137, 82, 24, T("SAVE"), BTN_GREEN, save_confirm_sel == 0 ? 1.05f : 1);
  ui_text_button(216, 137, 100, 24, T("DON'T SAVE"), BTN_GRAY, save_confirm_sel == 1 ? 1.05f : 1);
  ui_text_button(160, 169, 82, 22, T("CANCEL"), BTN_PINK, save_confirm_sel == 2 ? 1.05f : 1);
}

static void place(void) {
  int type = brush_type(), ox, oy;
  cell_offset(type, app.rotate, &ox, &oy);
  LObj o = {(uint16_t)(app.cur_x * 30 + 15 + ox), (int16_t)(app.cur_y * 30 + 15 + oy), (uint16_t)type, (uint8_t)(app.rotate & 3)};
  /* the same object in the same cell is replaced */
  int x0 = app.cur_x * 30, y0 = app.cur_y * 30;
  for (unsigned i = lower_bound(x0); i < count && level_objs[i].x < x0 + 30; i++)
    if (level_objs[i].type == type && level_objs[i].y >= y0 && level_objs[i].y < y0 + 30) {
      push_undo(UNDO_REMOVE, i, level_objs[i]);
      remove_at(i);
      break;
    }
  if (count >= CUSTOM_MAX) { app_notice(T("OBJECT LIMIT REACHED")); return; }
  unsigned i = insert_obj(o);
  push_undo(UNDO_ADD, i, o);
  edited();
}

/* Paint every crossed cell, not just the frames where the pointer happened
   to be sampled, so quick mouse movements do not leave gaps. */
static void place_line(int x0, int y0, int x1, int y1) {
  int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  int err = dx + dy;
  bool first = true;
  for (;;) {
    app.cur_x = x0;
    app.cur_y = y0;
    if (!first) place();
    first = false;
    if (x0 == x1 && y0 == y1) break;
    int e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

static void erase(void) {
  int i = find_in_cell(app.cur_x, app.cur_y, 1);
  if (i < 0) return;
  push_undo(UNDO_REMOVE, (unsigned)i, level_objs[i]);
  remove_at((unsigned)i);
  edited();
}

static void rotate_obj(void) {
  int i = find_in_cell(app.cur_x, app.cur_y, 1);
  if (i < 0) return;
  LObj *o = &level_objs[i];
  push_undo(UNDO_XF, (unsigned)i, *o);
  int ox, oy, nx, ny, r = o->xf & 3;
  cell_offset(o->type, r, &ox, &oy);
  cell_offset(o->type, r + 1, &nx, &ny);
  o->x = (uint16_t)(o->x - ox + nx);
  o->y = (int16_t)(o->y - oy + ny);
  o->xf = (uint8_t)((o->xf & ~3) | ((r + 1) & 3));
  /* keep the list sorted after the horizontal shift */
  LObj moved = *o;
  remove_at((unsigned)i);
  insert_obj(moved);
  undo_len = 0;   /* index-based history is no longer valid */
  edited();
}

/* Apply the currently selected editor tool to the cursor cell. */
static void apply_mouse_tool(void) {
  if (app.edit_mode == MODE_BUILD) place();
  else if (app.edit_mode == MODE_EDIT) rotate_obj();
  else erase();
}

static Undo apply_history(Undo u) {
  Undo inverse = u;
  if (u.op == UNDO_ADD) {
    if (u.index < count) {
      inverse.op = UNDO_REMOVE;
      inverse.obj = level_objs[u.index];
      remove_at(u.index);
    }
  } else if (u.op == UNDO_REMOVE) {
    if (count < CUSTOM_MAX) {
      inverse.op = UNDO_ADD;
      inverse.index = (uint16_t)insert_obj(u.obj);
    }
  } else if (u.index < count) {
    inverse.obj = level_objs[u.index];
    level_objs[u.index] = u.obj;
  }
  return inverse;
}

static void undo_last(void) {
  if (!undo_len) { app_notice(T("NOTHING TO UNDO")); return; }
  Undo inverse = apply_history(undo[--undo_len]);
  if (redo_len == UNDO_N) { memmove(redo, redo + 1, sizeof(Undo) * (UNDO_N - 1)); redo_len--; }
  redo[redo_len++] = inverse;
  edited();
}

static void redo_last(void) {
  if (!redo_len) { app_notice(T("NOTHING TO REDO")); return; }
  Undo inverse = apply_history(redo[--redo_len]);
  if (undo_len == UNDO_N) { memmove(undo, undo + 1, sizeof(Undo) * (UNDO_N - 1)); undo_len--; }
  undo[undo_len++] = inverse;
  edited();
}

static void pick(void) {
  int i = find_in_cell(app.cur_x, app.cur_y, 1);
  if (i < 0) return;
  app.brush = palette_index(level_objs[i].type);
  app.edit_page = app.brush / PAGE_ITEMS;
  app.rotate = level_objs[i].xf & 3;
  app.edit_mode = MODE_BUILD;
}

static void settings_tick(void) {
  if (app_hit(K_BACK | K_PROPS)) { settings_open = false; return; }
  if (app_hit(K_UP)) settings_sel = (settings_sel + 7) % 8;
  if (app_hit(K_DOWN)) settings_sel = (settings_sel + 1) % 8;
  if (settings_sel != 6) clear_armed = 0;
  if (settings_sel != 7) reset_armed = 0;
  int d = app_hit(K_RIGHT) ? 1 : app_hit(K_LEFT) ? -1 : 0;
  if (settings_sel == 0 && app_accept()) {
    animated_colors = !animated_colors;
    unsigned first = animated_colors ? THEME_STATIC_COUNT : 0;
    if ((animated_colors && meta.theme < THEME_STATIC_COUNT) ||
        (!animated_colors && meta.theme >= THEME_STATIC_COUNT)) {
      meta.theme = (uint16_t)first;
      fill_level(&edit_level, app.slot, &meta, count);
      edited();
    }
  }
  if (settings_sel == 0 && d) {
    unsigned first = animated_colors ? THEME_STATIC_COUNT : 0;
    unsigned limit = animated_colors ? THEME_COUNT - THEME_STATIC_COUNT : THEME_STATIC_COUNT;
    unsigned current = meta.theme >= first && meta.theme < first + limit ? meta.theme - first : 0;
    meta.theme = (uint16_t)(first + (current + limit + d) % limit);
    fill_level(&edit_level, app.slot, &meta, count); edited();
  }
  if (settings_sel == 1 && (d || app_accept())) {
    int mode = meta.flags & 7;
    meta.flags = (uint8_t)((meta.flags & ~7u) | ((mode + 8 + (d ? d : 1)) % 8));
    edited();
  }
  if ((settings_sel == 2 || settings_sel == 3) && (d || app_accept())) {
    unsigned bit = settings_sel == 2 ? 3 : 4;
    meta.flags ^= (uint8_t)(1u << bit);
    edited();
  }
  if (settings_sel == 4 && (d || app_accept())) {
    unsigned speed = start_speed_position((meta.flags >> 5) & 7);
    speed = (speed + (d ? (d > 0 ? 1 : 4) : 1)) % 5;
    meta.flags = (uint8_t)((meta.flags & 0x1f) | (start_speed_order[speed] << 5));
    edited();
  }
  if (settings_sel == 5) {
    if (app_accept()) {
      meta.stars_enabled = !meta.stars_enabled;
      if (meta.stars_enabled && !meta.stars) meta.stars = 1;
      fill_level(&edit_level, app.slot, &meta, count);
      edited();
    } else if (d && meta.stars_enabled) {
      int rating = (int)meta.stars + d;
      meta.stars = (uint8_t)clampi(rating, 1, 30);
      fill_level(&edit_level, app.slot, &meta, count);
      edited();
    }
  }
  if ((settings_sel == 6 || settings_sel == 7) && app_accept()) {
    bool reset = settings_sel == 7;
    int *armed = reset ? &reset_armed : &clear_armed;
    if (*armed) {
      count = 0;
      undo_len = redo_len = 0;
      clear_armed = reset_armed = 0;
      progress.custom_star_claimed &= ~((uint32_t)1u << app.slot);
      app_save_progress();
      if (reset) {
        /* Reset restores every level setting to its new-level default. */
        meta.theme = 0;
        animated_colors = false;
        meta.flags = (uint8_t)(1u << 5); /* Normal start speed */
        meta.stars = 0;
        meta.stars_enabled = false;
      }
      edited();
      app_notice(reset ? T("LEVEL RESET") : T("LEVEL CLEARED"));
    } else {
      *armed = 1;
    }
  }
}

void editor_tick(void) {
  if (app.fading_out) return;
#ifdef __EMSCRIPTEN__
  /* Modal editor panels consume pointer clicks before their keyboard-only
     early returns, so the overlays are fully operable without a keyboard. */
  {
    static bool modal_pointer_was_down;
    int px = 0, py = 0;
    bool down = (platform_pointer(&px, &py) & 1u) != 0;
    bool modal_consumed = save_confirm_open || keys_open || settings_open;
    if (down && !modal_pointer_was_down) {
      if (view_only && !settings_open && py < 48 && (px < 55 || px > 250)) {
        modal_consumed = true;
        if (px < 55) app.hit |= K_BACK;
        else if (py >= 24) app.hit |= K_PROPS;
        else app.hit |= K_EXE;
      } else if (save_confirm_open) {
        if (py >= 125 && py <= 185) save_confirm_sel = py >= 157 ? 2 : px < 160 ? 0 : 1;
        app.hit |= K_OK;
      } else if (keys_open) {
        keys_open = false;
        if (!(progress.options & OPT_KEYS_SEEN)) { progress.options |= OPT_KEYS_SEEN; app_save_progress(); }
      } else if (settings_open) {
        if (view_only) {
          settings_open = false;
        } else if (py >= 45 && py <= 180) {
          settings_sel = clampi((py - 56 + 11) / 22, 0, 5);
          app.hit |= (px >= 155 && px <= 225) ? K_RIGHT : K_OK;
        } else if (py >= 178 && py <= 205) {
          settings_sel = px < 190 ? 6 : 7;
          app.hit |= K_OK;
        } else if (py >= 205 && px < 70) app.hit |= K_BACK;
      }
    }
    if (modal_consumed && down) { mouse_left_was_down = true; mouse_ui_press = true; }
    modal_pointer_was_down = down;
  }
#endif
  if (save_confirm_open) { save_confirm_tick(); return; }
  if (keys_tick()) return;
  if (settings_open) {
    if (view_only) {
      if (app_hit(K_BACK | K_PROPS | K_EXE)) settings_open = false;
    } else settings_tick();
    return;
  }
  uint32_t h = app.hit;
  if (h & K_HITBOXES) {
    app.show_hitboxes = !app.show_hitboxes;
    return;
  }
  if (view_only) {
    if (h & K_BACK) { app.testing = false; app_go(SCR_CREATOR); return; }
    if (h & K_PROPS) { settings_open = true; settings_sel = 0; return; }
    if (h & K_EXE) {
      app.testing = true; app.level = LEVEL_COUNT + app.slot; app.practice = false; app_go(SCR_PLAY); return;
    }
    if (h & K_LEFT) app.cur_x--;
    if (h & K_RIGHT) app.cur_x++;
    if (h & K_UP) app.cur_y++;
    if (h & K_DOWN) app.cur_y--;
    app.cur_x = clampi(app.cur_x, 0, 2100);
    app.cur_y = clampi(app.cur_y, 0, 39);
    return;
  }

  /* Mouse controls are available on the desktop/browser build. Toolbar and
     palette controls are tested before the level canvas, so a UI click never
     accidentally places an object. A short canvas click places one object;
     holding for 350 ms enables paint-drag. Right-drag pans the camera. */
  {
    int mx = 0, my = 0;
    uint32_t buttons = platform_pointer(&mx, &my);
    bool left = (buttons & 1u) != 0, right = (buttons & 2u) != 0;
    if (right) {
      if (mouse_right_was_down) {
        app.edit_cam_x -= (float)(mx - mouse_last_x);
        app.edit_cam_y += (float)(my - mouse_last_y);
        if (app.edit_cam_x < -60) app.edit_cam_x = -60;
        if (app.edit_cam_x > 63000) app.edit_cam_x = 63000;
        if (app.edit_cam_y < 0) app.edit_cam_y = 0;
        if (app.edit_cam_y > 1200) app.edit_cam_y = 1200;
        editor_mouse_cell(mx, my, &app.cur_x, &app.cur_y);
      }
      mouse_last_x = mx; mouse_last_y = my;
    }
    if (left && !mouse_left_was_down) {
      mouse_left_started = platform_millis();
#ifdef __EMSCRIPTEN__
      mouse_ui_press = false;
      if (settings_open) {
        if (my >= 45 && my <= 180) {
          settings_sel = clampi((my - 56 + 11) / 22, 0, 5);
          if (mx >= 110 && mx <= 225) {
            h |= (mx < 155 ? K_OK : (mx < 205 ? K_RIGHT : K_RIGHT));
          } else h |= K_OK;
        } else if (my >= 178 && my <= 205) {
          settings_sel = mx < 190 ? 6 : 7;
          h |= K_OK;
        } else if (my >= 205 && mx < 70) h |= K_BACK;
        mouse_ui_press = true;
      } else if (keys_open) {
        keys_open = false;
        if (!(progress.options & OPT_KEYS_SEEN)) { progress.options |= OPT_KEYS_SEEN; app_save_progress(); }
        mouse_ui_press = true;
      } else if (save_confirm_open) {
        if (my >= 125 && my <= 185) save_confirm_sel = my >= 157 ? 2 : mx < 160 ? 0 : 1;
        h |= K_OK;
        mouse_ui_press = true;
      } else if (my >= 178 && my <= 239) {
        mouse_ui_press = true;
        if (my >= 182 && my <= 235 && mx < 57) {
          app.edit_mode = clampi((my - 190 + 10) / 20, 0, 2);
        } else if (my >= 180 && mx >= 68 && mx <= 260) {
          int col = (mx - 70) / 32, row = (my - 183) / 29;
          if (col >= 0 && col < 6 && row >= 0 && row < 2) {
            int idx = app.edit_page * PAGE_ITEMS + row * 6 + col;
            if (idx >= 0 && idx < (int)palette_count) { app.brush = idx; app.edit_mode = MODE_BUILD; }
          }
        } else if (mx >= 270 && my <= 211) {
          unsigned pages = palette_pages();
          int dot_cols = ((int)pages + 1) / 2;
          int dot_x0 = 286 - (dot_cols - 1) * 10 / 2;
          int row = my < 195 ? 0 : 1, col = 0, best = 1000;
          for (int d = 0; d < dot_cols; d++) {
            int distance = mx - (dot_x0 + d * 10);
            if (distance < 0) distance = -distance;
            if (distance < best) { best = distance; col = d; }
          }
          int page = row * dot_cols + col;
          if (page >= 0 && page < (int)pages && best <= 7) {
            int object_in_page = progress.editor_scroll_reset ? 0 : app.brush % PAGE_ITEMS;
            app.edit_page = page;
            app.brush = page * PAGE_ITEMS + object_in_page;
            if (app.brush >= (int)palette_count) app.brush = (int)palette_count - 1;
          }
        }
      } else if (my >= 0 && my <= 44 && mx >= 252 && mx <= 315) {
        mouse_ui_press = true;
        if (my <= 22) {
          app_notice(save_level() ? T("LEVEL SAVED") : T("SAVE FAILED - STORAGE FULL"));
          mouse_last_cell_x = mouse_last_cell_y = -1;
        } else {
          h |= K_EXE;
          mouse_last_cell_x = mouse_last_cell_y = -1;
        }
      }
#endif
      if (!mouse_ui_press && my >= 0 && my < 150) {
        editor_mouse_cell(mx, my, &app.cur_x, &app.cur_y);
        apply_mouse_tool();
        mouse_last_cell_x = app.cur_x;
        mouse_last_cell_y = app.cur_y;
      }
    } else if (left && !mouse_ui_press && my >= 0 && my < 150) {
      uint32_t held_ms = platform_millis() - mouse_left_started;
      int cell_x, cell_y;
      editor_mouse_cell(mx, my, &cell_x, &cell_y);
      app.cur_x = cell_x;
      app.cur_y = cell_y;
      if (held_ms >= 350) {
        if (cell_x != mouse_last_cell_x || cell_y != mouse_last_cell_y) {
          if (app.edit_mode == MODE_BUILD) {
            if (mouse_last_cell_x < 0 || mouse_last_cell_y < 0) place();
            else place_line(mouse_last_cell_x, mouse_last_cell_y, cell_x, cell_y);
          } else {
            apply_mouse_tool();
          }
          mouse_last_cell_x = cell_x;
          mouse_last_cell_y = cell_y;
        }
      }
    }
    if (!left) {
      mouse_last_cell_x = mouse_last_cell_y = -1;
      mouse_ui_press = false;
    }
    mouse_left_was_down = left;
    mouse_right_was_down = right;
  }

  if (h & K_BACK) {
    if (app.dirty) {
      save_confirm_open = true;
      save_confirm_sel = 0;
      save_confirm_action = CONFIRM_LEAVE;
    } else {
      app.testing = false;
      app_go(SCR_CREATOR);
    }
    return;
  }
  if (h & K_EXE) {
    if (app.dirty) {
      save_confirm_open = true;
      save_confirm_sel = 0;
      save_confirm_action = CONFIRM_PLAY;
    } else {
      app.testing = true;
      app.level = LEVEL_COUNT + app.slot;
      app.practice = false;
      app_go(SCR_PLAY);
    }
    return;
  }
  if (h & K_LEFT) app.cur_x--;
  if (h & K_RIGHT) app.cur_x++;
  if (h & K_UP) app.cur_y++;
  if (h & K_DOWN) app.cur_y--;
  app.cur_x = clampi(app.cur_x, 0, 2100);
  app.cur_y = clampi(app.cur_y, 0, 39);
  if (h & (K_PLUS | K_TOOL)) { app.brush = (app.brush + 1) % (int)palette_count; app.edit_mode = MODE_BUILD; }
  if (h & K_MINUS) { app.brush = (app.brush + (int)palette_count - 1) % (int)palette_count; app.edit_mode = MODE_BUILD; }
  static const uint32_t page_keys[9] = {K_PAGE1, K_PAGE2, K_PAGE3, K_PAGE4, K_PAGE5, K_PAGE6, K_PAGE7, K_PAGE8, K_PAGE9};
  unsigned pages = palette_pages();
  for (int page = 0; page < 9; page++) if ((h & page_keys[page]) && page < (int)pages) {
    int object_in_page = progress.editor_scroll_reset ? 0 : app.brush % PAGE_ITEMS;
    app.edit_page = page;
    app.brush = page * PAGE_ITEMS + object_in_page;
    if (app.brush >= (int)palette_count) app.brush = (int)palette_count - 1;
    app.edit_mode = MODE_BUILD;
  }
  app.edit_page = app.brush / PAGE_ITEMS;
  if (h & (K_SHIFT | K_ROTATE_CW)) app.rotate = (app.rotate + 1) & 3;
  if ((h & K_ROTATE_CCW) == K_ROTATE_CCW) app.rotate = (app.rotate + 3) & 3;
  if (h & K_CHECK) app.edit_mode = (app.edit_mode + 1) % 3;
  if (h & (K_OK)) {
    if (app.edit_mode == MODE_BUILD) place();
    else if (app.edit_mode == MODE_EDIT) rotate_obj();
    else erase();
  }
  if (h & K_ERASE) erase();
  if ((h & K_UNDO) && !(h & K_SAVE)) undo_last();
  if (h & K_REDO) redo_last();
  if (h & K_COPY) pick();
  if ((h & K_SAVE) && !(h & K_UNDO)) app_notice(save_level() ? T("LEVEL SAVED") : T("SAVE FAILED - STORAGE FULL"));
  if (h & K_PROPS) { settings_open = true; settings_sel = 0; clear_armed = reset_armed = 0; }
}

void editor_frame(float dt) {
  /* camera keeps the cursor inside the view */
  float cx = app.cur_x * 30 + 15, cy = app.cur_y * 30 + 15;
  float want_x = app.edit_cam_x, want_y = app.edit_cam_y;
  if (cx - want_x < 90) want_x = cx - 90;
  if (cx - want_x > VIEW_W - 90) want_x = cx - (VIEW_W - 90);
  if (want_x < -60) want_x = -60;
  /* the bottom panel hides the lowest 90 units of the view */
  if (cy - want_y > 250) want_y = cy - 250;
  if (cy - want_y < 15) want_y = cy - 15;
  if (want_y < 0) want_y = 0;
  float k = fminf(1, dt * 14);
  app.edit_cam_x += (want_x - app.edit_cam_x) * k;
  app.edit_cam_y += (want_y - app.edit_cam_y) * k;
  Game *g = &app.g;
  memset(g, 0, sizeof(*g));
  g->L = &edit_level;
  g->cam_x = app.edit_cam_x;
  g->cam_y = app.edit_cam_y;
  g->ground_x = g->bg_x = app.edit_cam_x;
  g->dead = true;
  for (int c = 0; c < CH_COUNT; c++) memcpy(g->ch[c].cur, edit_level.colors[c], 3);
  memset(&opts, 0, sizeof(opts));
  opts.p1 = app_p1();
  opts.p2 = app_p2();
  opts.editor = true;
  opts.hide_player = true;
  opts.show_hitboxes = app.show_hitboxes;
  opts.time = app.t;
  scene_prepare(g, &opts);
}

/* ------------------------------------------------------------ key guide */

/* The calculator's keys (its screen left out), and the ones the editor uses
 * labelled on both sides: the key's name, what it does, and a line to it.
 * Shown the first time the editor opens, and from My Levels anytime. */

typedef struct {
  int16_t x, y;     /* the key's centre on the drawing */
  const char *name, *what;
} KeyLabel;

/* sorted from top to bottom on each side, so the lines do not cross */
static const KeyLabel keys_left[] = {
    {159, 57, T("HOME"), T("QUIT")},           {126, 66, T("ARROWS"), T("MOVE")},
    {121, 95, "SHIFT", T("ROTATE")},           {136, 95, "ALPHA", T("UNDO")},
    {151, 95, "X,N,T", T("COPY BLOCK")},       {136, 108, "LN", T("SETTINGS")},
    {123, 178, "0", T("CHANGE MODE")},
};
static const KeyLabel keys_right[] = {
    {181, 62, "OK", T("USE THE MODE")},        {198, 62, T("BACK"), T("SAVE, LEAVE")},
    {166, 95, "VAR", T("SAVE")},               {181, 95, T("TOOLBOX"), T("NEXT BLOCK")},
    {196, 95, T("BACKSPACE"), T("DELETE")},    {177, 164, "+", T("NEXT BLOCK")},
    {195, 164, "-", T("PREV BLOCK")},          {195, 178, "EXE", T("PLAYTEST")},       {198, 118, "SHIFT + 9", T("HITBOXES")},
};

static void thin_line(int x0, int y0, int x1, int y1, color_t c, unsigned a) {
  int dx = x1 > x0 ? x1 - x0 : x0 - x1, dy = y1 > y0 ? y0 - y1 : y1 - y0;
  int sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
  for (;;) {
    gfx_blend(x0, y0, 1, 1, c, a);
    if (x0 == x1 && y0 == y1) break;
    int e2 = 2 * err;
    if (e2 >= dy) err += dy, x0 += sx;
    if (e2 <= dx) err += dx, y0 += sy;
  }
}

static bool key_used(int x, int y) {
  if (x >= 111 && x < 142 && y >= 52 && y < 83) return true; /* the arrows */
  for (unsigned i = 0; i < sizeof keys_left / sizeof *keys_left; i++)
    if (keys_left[i].x >= x && keys_left[i].x < x + 16 && keys_left[i].y >= y && keys_left[i].y < y + 11) return true;
  for (unsigned i = 0; i < sizeof keys_right / sizeof *keys_right; i++)
    if (keys_right[i].x >= x && keys_right[i].x < x + 16 && keys_right[i].y >= y && keys_right[i].y < y + 11) return true;
  return false;
}

static void key(int x, int y, int w, int h, color_t c) {
  color_t face = key_used(x, y) ? rgb(255, 214, 90) : c;
  gfx_round_rect(x, y, w, h, 3, rgb(90, 90, 96), 256);
  gfx_round_rect(x + 1, y + 1, w - 2, h - 2, 2, face, 256);
}

static void keys_draw(void) {
#ifdef __EMSCRIPTEN__
  static const char *const left[] = {
    "1  LEFT ARROW - MOVE LEFT", "2  RIGHT ARROW - MOVE RIGHT",
    "3  UP ARROW - MOVE / JUMP", "4  DOWN ARROW - MOVE DOWN",
    "5  ENTER / CLICK - CONFIRM", "6  TEST BUTTON - PLAYTEST / JUMP",
    "7  END - BACK / PAUSE", "8  HOME - EXIT",
    "9  TAB - NEXT OBJECT", "10  SHIFT - ROTATE",
    "11  BACKSPACE - ERASE / N - NOCLIP", "12  SAVE BUTTON - SAVE",
    "13  COMMA - UNDO", "14  PERIOD - REDO", "15  Z - CHECKPOINT"
  };
  static const char *const right[] = {
    "16  X - DELETE CHECKPOINT", "17  + / = - NEXT OBJECT",
    "18  - / _ - PREV OBJECT", "19  X - PICK OBJECT",
    "20  / OR ~ - SETTINGS", "21  H - HITBOXES",
    "22  1 - PALETTE PAGE 1", "23  2 - PALETTE PAGE 2",
    "24  3 - PALETTE PAGE 3", "25  4 - PALETTE PAGE 4",
    "26  5 - PALETTE PAGE 5", "27  6 - PALETTE PAGE 6",
    "28  7 - PALETTE PAGE 7", "29  8 - PALETTE PAGE 8",
    "30  9 - PALETTE PAGE 9"
  };
  gfx_blend(0, 0, GFX_W, GFX_H, rgb(10, 14, 40), 245);
  ui_title(FONT_BIG, 160, 18, T("COMPUTER CONTROLS"));
  for (int i = 0; i < 15; i++) {
    gfx_text(FONT_SMALL, 6, 39 + i * 10, left[i], GOLD_TOP, GOLD_BOTTOM, 150);
    gfx_text(FONT_SMALL, 162, 39 + i * 10, right[i], GOLD_TOP, GOLD_BOTTOM, 152);
  }
  gfx_text_center(FONT_SMALL, 160, 202, T("LEFT CLICK: PLACE  |  HOLD 0.35S: PAINT"), 0xffff, 0xffff, 300);
  gfx_text_center(FONT_SMALL, 160, 214, T("RIGHT-DRAG: PAN THE LEVEL"), 0xffff, 0xffff, 300);
  gfx_text_center(FONT_SMALL, 160, 232, T("ENTER / END: CLOSE"), 0xffff, 0xffff, 250);
  return;
#endif
  gfx_blend(0, 0, GFX_W, GFX_H, rgb(10, 14, 40), 235);
  ui_title(FONT_BIG, 160, 22, T("EDITOR KEYS"));
  /* the calculator, without its screen */
  gfx_round_rect(108, 42, 104, 152, 10, rgb(60, 62, 70), 256);
  gfx_round_rect(110, 44, 100, 148, 9, rgb(236, 236, 238), 256);
  key(122, 52, 9, 9, 0xffff);   /* up */
  key(122, 72, 9, 9, 0xffff);   /* down */
  key(111, 62, 10, 9, 0xffff);  /* left */
  key(132, 62, 10, 9, 0xffff);  /* right */
  gfx_round_rect(150, 53, 19, 9, 4, rgb(255, 176, 40), 256);  /* home */
  gfx_round_rect(150, 68, 19, 9, 4, rgb(50, 50, 56), 256);    /* on/off */
  gfx_round_rect(175, 56, 13, 13, 6, rgb(90, 90, 96), 256);   /* OK */
  gfx_round_rect(176, 57, 11, 11, 5, rgb(255, 214, 90), 256);
  gfx_round_rect(192, 56, 13, 13, 6, rgb(90, 90, 96), 256);   /* back */
  gfx_round_rect(193, 57, 11, 11, 5, rgb(255, 214, 90), 256);
  for (int r = 0; r < 3; r++)
    for (int c = 0; c < 6; c++) key(114 + c * 15, 90 + r * 13, 14, 11, 0xffff);
  for (int r = 0; r < 4; r++)
    for (int c = 0; c < 5; c++) key(114 + c * 18, 131 + r * 14, 17, 12, 0xffff);
  /* the labels: the key's name, what it does, and a line to the key */
  color_t line = rgb(255, 150, 0);
  unsigned nl = sizeof keys_left / sizeof *keys_left, nr = sizeof keys_right / sizeof *keys_right;
  for (unsigned i = 0; i < nl; i++) {
    const KeyLabel *k = &keys_left[i];
    int y = 48 + (int)i * 23;
    if (NP_TEXT_EXTRA && (uint8_t)k->what[0] >= 0xE0) { /* Chinese, taller: the key and what it does on one line */
      int ww = gfx_text_width(FONT_SMALL, k->what);
      gfx_text_right(FONT_SMALL, 100 - ww - 2, y + 11, k->name, GOLD_TOP, GOLD_BOTTOM, 256);
      gfx_text_right(FONT_SMALL, 100, y + 11, k->what, 0xffff, 0xffff, 220);
    } else {
      gfx_text_right(FONT_SMALL, 100, y + 8, k->name, GOLD_TOP, GOLD_BOTTOM, 256);
      gfx_text_right(FONT_SMALL, 100, y + 18, k->what, 0xffff, 0xffff, 220);
    }
    thin_line(102, y + 4, k->x, k->y, line, 256);
    gfx_round_rect(k->x - 1, k->y - 1, 3, 3, 1, line, 256);
  }
  for (unsigned i = 0; i < nr; i++) {
    const KeyLabel *k = &keys_right[i];
    int y = 44 + (int)i * 20;
    if (NP_TEXT_EXTRA && (uint8_t)k->what[0] >= 0xE0) {
      gfx_text(FONT_SMALL, 220, y + 11, k->name, GOLD_TOP, GOLD_BOTTOM, 256);
      gfx_text(FONT_SMALL, 220 + gfx_text_width(FONT_SMALL, k->name) + 2, y + 11, k->what, 0xffff, 0xffff, 220);
    } else {
      gfx_text(FONT_SMALL, 220, y + 8, k->name, GOLD_TOP, GOLD_BOTTOM, 256);
      gfx_text(FONT_SMALL, 220, y + 18, k->what, 0xffff, 0xffff, 220);
    }
    thin_line(218, y + 4, k->x, k->y, line, 256);
    gfx_round_rect(k->x - 1, k->y - 1, 3, 3, 1, line, 256);
  }
  gfx_text_center(FONT_SMALL, 160, 232, T("OK: GOT IT"), 0xffff, 0xffff, 230);
}

/* while the guide is open it takes the keys; closing it the first time
   remembers it was seen */
static bool keys_tick(void) {
  if (!keys_open) return false;
  if (app_hit(K_OK | K_EXE | K_BACK)) {
    keys_open = false;
    if (!(progress.options & OPT_KEYS_SEEN)) {
      progress.options |= OPT_KEYS_SEEN;
      app_save_progress();
    }
  }
  return true;
}

/* ------------------------------------------------------------ drawing */

/* Short labels for every object in the editor palette. The compact tiles
 * show the sprite above its name so objects remain identifiable even when a
 * source sprite is missing or too similar to another object. */
static const char *const editor_icon_names[] = {
  "BLOCK",
  "INV BLOCK",
  "INV SLAB",
  "GRID T",
  "GRID TL",
  "GRID LTR",
  "GRID LR",
  "GRID C",
  "PLANK",
  "SPIKE",
  "SM SPIKE",
  "MD SPIKE",
  "INV SPIKE",
  "INV SM SPIKE",
  "INV TINY SPIKE",
  "INV HALF SPIKE",
  "PIT",
  "GRID DEC",
  "SLOPE",
  "SLOPE",
  "BLOCK W SLOPE",
  "Y PAD",
  "P PAD",
  "B PAD",
  "R PAD",
  "Y ORB",
  "P ORB",
  "B ORB",
  "G ORB",
  "R ORB",
  "TOGGLE",
  "DASH",
  "DASH G",
  "SPIDER ORB",
  "SHIP",
  "CUBE",
  "BALL",
  "UFO",
  "WAVE",
  "ROBOT",
  "SPIDER PORTAL",
  "SWING",
  "GRAV F",
  "GRAV N",
  "COIN",
  "ROD 1",
  "ROD 2",
  "ROD 3",
  "D SPIKE 3",
  "D SPIKE 4",
  "CHAIN",
  "STAR",
  "SIZE NORMAL",
  "SIZE MINI",
  "SLOW",
  "NORMAL",
  "FAST",
  "FASTER",
  "FASTEST",
  "DUAL ON",
  "DUAL OFF",
  "MIRROR ON",
  "MIRROR OFF",
  "CLUB SPIKE",
  "CLUB SM SPIKE",
  "CLUB TINY SPIKE",
  "BLACK T",
  "BLACK TL",
  "BLACK C",
  "BLACK IN",
  "BLACK LTR",
  "BLACK LR",
  "BEVEL ALL",
  "BEVEL T",
  "BEVEL C",
  "BEVEL LR",
  "BEVEL SLAB",
  "BEVEL PIPE",
  "BEVEL PIPE CONN",
  "BEVEL PIPE DOWN",
  "BEVEL PIPE UP",
  "BRICK ALL",
  "BRICK T",
  "BRICK TL",
  "BRICK C",
  "BRICK IN",
  "BRICK LTR",
  "BRICK LR",
  "BRICK MID",
  "BRICK BOND",
  "BRICK LEFT 1",
  "BRICK RIGHT 1",
  "BRICK LEFT 2",
  "BRICK RIGHT 2",
  "BRICKS 1",
  "SBRICKS",
  "SBRICKS RECESS",
  "SBRICK PILE L",
  "SBRICK PILE R",
  "SBRICKS LEFT",
  "STONE T",
  "STONE TL",
  "STONE C",
  "STONE IN",
  "STONE LTR",
  "STONE LR",
  "STONE CREN",
  "STONE CHECK",
  "METAL SLAB",
  "METAL SLAB 2",
  "FAKE SPIKE",
  "FAKE SPIKE H",
  "FAKE SPIKE S"
};
_Static_assert(sizeof editor_icon_names / sizeof editor_icon_names[0] == EDITOR_TYPES,
               "editor palette labels must match the object list");

static const char *editor_palette_label(unsigned type) {
  for (unsigned i = 0; i < EDITOR_TYPES; i++)
    if (editor_types[i] == type) return editor_icon_names[i];
  /* Keep every added saw/blade identifiable in the compact palette. */
  switch (type) {
    case OT_SAW_BIG: return "BIG SAW";
    case OT_SAW_MED: return "MED SAW";
    case OT_SAW_SMALL: return "SM SAW";
    case OT_BLADE_BIG: return "BIG BLADE";
    case OT_BLADE_MED: return "MED BLADE";
    case OT_BLADE_SMALL: return "SM BLADE";
    case OT_OBLADE_BIG: return "BIG O BLADE";
    case OT_OBLADE_MED: return "MED O BLADE";
    case OT_OBLADE_SMALL: return "SM O BLADE";
    case OT_GEAR_L: return "BIG GEAR";
    case OT_GEAR_M: return "MED GEAR";
    case OT_GEAR_S: return "SM GEAR";
    case OT_WHEEL_L: return "BIG WHEEL";
    case OT_WHEEL_M: return "MED WHEEL";
    case OT_WHEEL_S: return "SM WHEEL";
    case OT_SPIKEWHEEL: return "SPIKE WHEEL";
    case OT_CARTWHEEL_L: return "BIG CART";
    case OT_CARTWHEEL_M: return "MED CART";
    case OT_CARTWHEEL_S: return "SM CART";
    case OT_COGSAW_L: return "BIG COGSAW";
    case OT_COGSAW_M: return "MED COGSAW";
    case OT_COGSAW_S: return "SM COGSAW";
    case OT_DARKBLADE_L: return "BIG DARK";
    case OT_DARKBLADE_M: return "MED DARK";
    case OT_SCYTHE: return "SCYTHE";
#if ND_EXTRA_LEVELS
    case OT_LIGHT_BLADE_L: return "BIG LIGHT";
    case OT_LIGHT_BLADE_M: return "MED LIGHT";
    case OT_LIGHT_BLADE_S: return "SM LIGHT";
#endif
    default: return "";
  }
}

static const char *editor_icon_fallback(int type) {
  switch (type) {
    case OT_RED_PAD: return "R PAD";
    case OT_ORB_GREEN: return "G ORB";
    case OT_RED_ORB: return "R ORB";
    case OT_TOGGLE_ORB: return "TOGGLE";
    case OT_DASH_ORB: return "DASH";
    case OT_DASH_ORB_G: return "DASH+";
    case OT_SPIDER_ORB: return "SPIDER";
    case OT_WAVE_PORTAL: return "WAVE";
    case OT_ROBOT_PORTAL: return "ROBOT";
    case OT_SPIDER_PORTAL: return "SPIDER";
    case OT_SWING_PORTAL: return "SWING";
    default: return NULL;
  }
}

static void draw_type_icon(int type, int cx, int cy, int box, int rot, unsigned alpha) {
  /* Fit the complete multipart object, not just its largest individual
     sprite. Part offsets and sprite anchors can make the combined artwork
     substantially wider/taller than any one source image. */
  if (type < 0 || type >= OT_COUNT) return;
  const ObjDef *d = &objdefs[type];
  float cs = rot == 1 ? 0.f : rot == 2 ? -1.f : rot == 3 ? 0.f : 1.f;
  float sn = rot == 1 ? 1.f : rot == 2 ? 0.f : rot == 3 ? -1.f : 0.f;
  float minx = 1e9f, miny = 1e9f, maxx = -1e9f, maxy = -1e9f;
  bool found = false;
  for (int k = 0; k < d->nparts; k++) {
    const ObjPart *pt = OBJ_PART(d, k);
    if (pt->ctype >= CT_GLOW || pt->sprite < 0 || pt->sprite >= SPR_LV_END) continue;
    const Sprite *s = sprite_def(pt->sprite);
    if (!s || s->w <= 0 || s->h <= 0) continue;
    float ox = pt->dx4 / 4.f * (2.f / 3), oy = -pt->dy4 / 4.f * (2.f / 3);
    float x[2] = {ox - s->ax, ox + s->w - s->ax};
    float y[2] = {oy - s->ay, oy + s->h - s->ay};
    for (int a = 0; a < 2; a++) for (int b = 0; b < 2; b++) {
      float rx = x[a] * cs - y[b] * sn, ry = x[a] * sn + y[b] * cs;
      if (rx < minx) minx = rx;
      if (rx > maxx) maxx = rx;
      if (ry < miny) miny = ry;
      if (ry > maxy) maxy = ry;
    }
    found = true;
  }
  if (!found) {
    const char *name = editor_icon_fallback(type);
    if (name) {
      color_t bg = type == OT_RED_PAD || type == OT_RED_ORB || type == OT_DASH_ORB_G ? rgb(180, 55, 65) :
                   type == OT_ORB_GREEN || type == OT_DASH_ORB ? rgb(45, 145, 85) :
                   type == OT_WAVE_PORTAL ? rgb(50, 125, 220) :
                   type == OT_ROBOT_PORTAL ? rgb(170, 115, 55) :
                   type == OT_SPIDER_ORB || type == OT_SPIDER_PORTAL ? rgb(125, 75, 175) :
                   type == OT_SWING_PORTAL ? rgb(50, 155, 165) : rgb(120, 105, 145);
      int r = box / 2;
      gfx_round_rect(cx - r, cy - r, box, box, 4, bg, alpha);
      gfx_text_center(FONT_SMALL, cx, cy + 3, name, 0xffff, 0xffff, alpha);
    }
    return;
  }
  float width = maxx - minx, height = maxy - miny;
  float span = width > height ? width : height;
  if (span < 1.f) span = 1.f;
  float sc = (box > 2 ? box - 2 : box) / span;
  if (sc > 1.f) sc = 1.f;
  float midx = (minx + maxx) * .5f, midy = (miny + maxy) * .5f;
  for (int k = d->nparts - 1; k >= 0; k--) {
    const ObjPart *pt = OBJ_PART(d, k);
    if (pt->ctype >= CT_GLOW || pt->sprite < 0 || pt->sprite >= SPR_LV_END) continue;
    const Sprite *s = sprite_def(pt->sprite);
    if (!s) continue;
    color_t tint = pt->ctype == CT_BLACK ? 0 : pt->ctype == CT_P1ADD ? app_p1() : pt->ctype == CT_P2ADD ? app_p2() : 0xffff;
    int mode = pt->ctype == CT_P1ADD || pt->ctype == CT_P2ADD ? BLEND_ADD : BLEND_NORMAL;
    float ox = pt->dx4 / 4.f * (2.f / 3), oy = -pt->dy4 / 4.f * (2.f / 3);
    float rx = ox * cs - oy * sn, ry = ox * sn + oy * cs;
    gfx_sprite_ex(pt->sprite, (int)((cx + (rx - midx) * sc) * 16),
                  (int)((cy + (ry - midy) * sc) * 16), rot * 90 * 16,
                  (int)(sc * 256), 0, tint, alpha, mode);
  }
}

static void draw_cursor(void) {
  const Game *g = &app.g;
  float sx = wx_to_sx(g, app.cur_x * 30.0f), sy = wy_to_sy(g, app.cur_y * 30.0f + 30);
  int x = (int)floorf(sx + .5f), y = (int)floorf(sy + .5f);
  if (!view_only && app.edit_mode == MODE_BUILD) {
    int ox, oy, t = brush_type();
    cell_offset(t, app.rotate, &ox, &oy);
    draw_type_icon(t, x + 10 + ox * 2 / 3, y + 10 - oy * 2 / 3, 40, app.rotate, 150);
  }
  color_t c = app.edit_mode == MODE_BUILD ? 0xffff : app.edit_mode == MODE_EDIT ? rgb(0, 255, 0) : rgb(255, 60, 60);
  unsigned a = (unsigned)(170 + 80 * sinf(app.t * 6));
  gfx_blend(x, y, 21, 2, c, a);
  gfx_blend(x, y + 19, 21, 2, c, a);
  gfx_blend(x, y + 2, 2, 17, c, a);
  gfx_blend(x + 19, y + 2, 2, 17, c, a);
}

static void panel(void) {
  const int top = 178;
  gfx_blend(0, top, GFX_W, GFX_H - top, 0, 190);
  gfx_fill(0, top, GFX_W, 1, rgb(90, 90, 90));
  if (view_only) {
    ui_title(FONT_BIG, 160, 203, T("VIEW ONLY"));
    gfx_text_center(FONT_SMALL, 160, 224, T("LEVEL AND SETTINGS ARE LOCKED"), 0xffff, 0xffff, 230);
    return;
  }
  static const char *const modes[3] = {T("BUILD"), T("EDIT"), T("DELETE")};
  for (int i = 0; i < 3; i++) ui_text_button(30, top + 12 + i * 20, 50, 17, modes[i], app.edit_mode == i ? BTN_GREEN : BTN_GRAY, 1);
  int page = app.edit_page;
  unsigned pages = palette_pages();
  if (page >= (int)pages) page = (int)pages - 1;
  for (int k = 0; k < PAGE_ITEMS; k++) {
    int idx = page * PAGE_ITEMS + k;
    if (idx >= (int)palette_count) break;
    int bx = 70 + (k % 6) * 32, by = top + 5 + (k / 6) * 29;
    bool on = idx == app.brush;
    gfx_round_rect(bx, by, 28, 26, 4, 0, 256);
    gfx_round_rect(bx + 1, by + 1, 26, 24, 3, on ? rgb(90, 210, 60) : rgb(150, 150, 150), 256);
    gfx_round_rect(bx + 2, by + 2, 24, 22, 3, on ? rgb(60, 160, 40) : rgb(105, 105, 105), 256);
    draw_type_icon(palette_types[idx], bx + 14, by + 8, 11, 0, 256);
#if ND_EXTRA_LEVELS
    gfx_text_ex(FONT_SMALL, bx + 14, by + 20, editor_palette_label(palette_types[idx]), 179, 0, 0xffff, 256);
#else
    gfx_text_center(FONT_SMALL, bx + 14, by + 23, editor_palette_label(palette_types[idx]), 0xffff, 0xffff, 256);
#endif
  }
  const int dot_cols = ((int)pages + 1) / 2;
  const int dot_step = 10;
  const int dot_x0 = 286 - (dot_cols - 1) * dot_step / 2;
  for (int i = 0; i < (int)pages; i++) {
    int row = i / dot_cols, col = i % dot_cols;
    int dx = dot_x0 + col * dot_step, dy = top + 8 + row * 11;
    gfx_disc(dx * 16, dy * 16, 4 * 16, 0, 200, BLEND_NORMAL);
    gfx_disc(dx * 16, dy * 16, 3 * 16, i == page ? rgb(0, 255, 255) : rgb(125, 125, 125), 256, BLEND_NORMAL);
  }
  char buf[16]; int n = gfx_format_uint(buf, count);
  buf[n++] = '/'; gfx_format_uint(buf + n, CUSTOM_MAX);
  color_t count_color = (storage_full || count >= CUSTOM_MAX) ? rgb(255, 55, 55) : 0xffff;
  gfx_text_center(FONT_SMALL, 286, top + 40, buf, count_color, count_color, 256);
  static const char *const rots[4] = {T("ROT 0"), T("ROT 90"), T("ROT 180"), T("ROT 270")};
  gfx_text_center(FONT_SMALL, 286, top + 50, rots[app.rotate], 0xffff, 0xffff, 220);
}

static void settings_draw(void) {
  ui_dim(110);
  ui_window_brown(32, 12, 256, 216);
  if (view_only) {
    uint8_t bg[3], g1[3];
    unsigned theme = meta.theme < THEME_COUNT ? meta.theme : 0;
    theme_colors(theme < THEME_STATIC_COUNT ? theme : 0, bg, g1);
    if (theme >= THEME_STATIC_COUNT) {
      Level preview; memset(&preview, 0, sizeof(preview)); theme_animation(&preview, theme);
      memcpy(bg, preview.colors[CH_BG], 3);
    }
    ui_title(FONT_BIG, 160, 36, T("BACKGROUND COLOR"));
    gfx_round_rect(70, 66, 220, 72, 8, rgb(70, 60, 50), 256);
    gfx_round_rect(75, 71, 210, 62, 5, rgb(bg[0], bg[1], bg[2]), 256);
    gfx_text_center(FONT_SMALL, 180, 163, theme_label(theme), 0xffff, 0xffff, 256);
    char rgb_text[24];
    gfx_format_uint(rgb_text, bg[0]);
    unsigned len = strlen(rgb_text); rgb_text[len++] = ',';
    rgb_text[len++] = ' ';
    char part[8]; gfx_format_uint(part, bg[1]); strcpy(rgb_text + len, part);
    len = strlen(rgb_text); rgb_text[len++] = ',';
    rgb_text[len++] = ' ';
    gfx_format_uint(part, bg[2]); strcpy(rgb_text + len, part);
    gfx_text_center(FONT_SMALL, 180, 185, "RGB", 0xffff, 0xffff, 256);
    gfx_text_center(FONT_SMALL, 180, 198, rgb_text, 0xffff, 0xffff, 256);
    gfx_text_center(FONT_SMALL, 160, 216, T("BACK: CLOSE"), rgb(255, 230, 190), rgb(255, 230, 190), 220);
    return;
  }
  ui_title(FONT_BIG, 160, 36, T("LEVEL SETTINGS"));
  uint8_t bg[3], g1[3];
  unsigned theme = meta.theme < THEME_COUNT ? meta.theme : 0;
  theme_colors(theme < THEME_STATIC_COUNT ? theme : 0, bg, g1);
  if (theme >= THEME_STATIC_COUNT) {
    Level preview; memset(&preview, 0, sizeof(preview)); theme_animation(&preview, theme);
    memcpy(bg, preview.colors[CH_BG], 3); memcpy(g1, preview.colors[CH_G1], 3);
  }
  static const char *const labels[6] = {
    T("COLORS"), T("START MODE"), T("START SIZE"), T("START DUAL"),
    T("START SPEED"), T("STARS")
  };
  static const char *const start_modes[8] = {
    T("CUBE"), T("SHIP"), T("BALL"), T("UFO"), T("WAVE"), T("ROBOT"), T("SPIDER"), T("SWING")
  };
  static const char *const speeds[5] = {T("NORMAL"), T("FAST"), T("FASTER"), T("FASTEST 1.849X"), T("SLOW")};
  for (int i = 0; i < 6; i++) {
    int y = 56 + i * 22;
    color_t t = settings_sel == i ? GOLD_TOP : 0xffff, b = settings_sel == i ? GOLD_BOTTOM : 0xffff;
    gfx_text(FONT_SMALL, 48, y + 4, labels[i], t, b, 256);
  }
  gfx_round_rect(157, 50, 16, 15, 3, 0, 256);
  gfx_fill(158, 51, 14, 13, rgb(bg[0], bg[1], bg[2]));
  gfx_text(FONT_SMALL, 126, 61, T("A"), 0xffff, 0xffff, 256);
  ui_checkbox(145, 57, animated_colors, 1.0f);
  gfx_text(FONT_SMALL, 180, 60, theme_label(theme), 0xffff, 0xffff, 256);
  gfx_text(FONT_SMALL, 180, 82, start_modes[(meta.flags & 7) < 8 ? (meta.flags & 7) : 0], 0xffff, 0xffff, 256);
  gfx_text(FONT_SMALL, 180, 104, (meta.flags & (1u << 3)) ? T("MINI") : T("NORMAL"), 0xffff, 0xffff, 256);
  gfx_text(FONT_SMALL, 180, 126, (meta.flags & (1u << 4)) ? T("ON") : T("OFF"), 0xffff, 0xffff, 256);
  gfx_text(FONT_SMALL, 180, 148, speeds[start_speed_position((meta.flags >> 5) & 7)], 0xffff, 0xffff, 256);
  ui_checkbox(145, 167, meta.stars_enabled, 1.0f);
  if (meta.stars_enabled) {
    char rating[8]; gfx_format_uint(rating, meta.stars);
    gfx_text(FONT_SMALL, 180, 170, rating, 0xffff, 0xffff, 256);
    gfx_sprite(SPR_STAR_UI, 196, 166, 0, 0xffff, 256, BLEND_NORMAL);
  } else {
    gfx_text(FONT_SMALL, 180, 170, T("OFF"), 0xffff, 0xffff, 256);
  }
  gfx_text(FONT_SMALL, 48, 188, T("LEVEL"), settings_sel >= 6 ? GOLD_TOP : 0xffff,
           settings_sel >= 6 ? GOLD_BOTTOM : 0xffff, 256);
  ui_text_button(145, 188, 82, 20, clear_armed ? T("SURE?") : T("CLEAR"), clear_armed ? BTN_PINK : BTN_GRAY,
                 settings_sel == 6 ? 1.08f : 1);
  ui_text_button(238, 188, 82, 20, reset_armed ? T("SURE?") : T("RESET"), reset_armed ? BTN_PINK : BTN_GRAY,
                 settings_sel == 7 ? 1.08f : 1);
  gfx_text_center(FONT_SMALL, 160, 216, T("LEFT RIGHT: CHANGE    BACK: CLOSE"), rgb(255, 230, 190), rgb(255, 230, 190), 220);
}

void editor_draw(void) {
  scene_draw();
  draw_cursor();
  panel();
  const int y0 = 12 - NP_TEXT_EXTRA, y1 = 24 + 2 * NP_TEXT_EXTRA; /* (further apart for Chinese letters) */
  gfx_text(FONT_SMALL, 6, y0, slot_names[app.slot], 0xffff, 0xffff, 230);
  {
    bool official = (progress.custom_official_mask & (1u << app.slot)) != 0;
    bool has_rating = official || meta.stars_enabled;
    if (has_rating) {
      unsigned rating = official ? progress.custom_official_stars[app.slot] : meta.stars;
      bool claimed = official ? (progress.custom_gold_claimed & (1u << app.slot)) :
                                (progress.custom_star_claimed & (1u << app.slot));
      int sx = 12 + gfx_text_width(FONT_SMALL, slot_names[app.slot]);
      if (sx > 205) sx = 205;
      gfx_sprite(official ? SPR_STAR_UI_GOLD : SPR_STAR_UI, sx, y0 + 5, 0, 0xffff, 256, BLEND_NORMAL);
      char star_count[8]; gfx_format_uint(star_count, rating);
      gfx_text(FONT_SMALL, sx + 10, y0, star_count,
               claimed ? (official ? rgb(255, 220, 30) : rgb(220, 225, 235)) : 0xffff,
               claimed ? (official ? rgb(255, 180, 0) : rgb(165, 175, 190)) : 0xffff, 230);
    }
  }
  if (app.dirty) gfx_text(FONT_SMALL, 6, y1, T("UNSAVED"), rgb(255, 220, 120), rgb(255, 180, 60), 230);
  if (app.show_hitboxes) gfx_text(FONT_SMALL, 6, y1 + 12, T("Hitboxes"), rgb(80, 190, 255), rgb(80, 190, 255), 230);
#ifdef __EMSCRIPTEN__
  if (view_only) gfx_text_right(FONT_SMALL, 314, y0, T("EXE: PLAYTEST"), 0xffff, 0xffff, 200);
  else {
    ui_text_button(282, 12, 56, 18, T("SAVE"), BTN_GREEN, 1);
    ui_text_button(282, 32, 56, 18, T("TEST"), BTN_CYAN, 1);
  }
#endif
  if (view_only) gfx_text_right(FONT_SMALL, 314, y1, T("LN: BACKGROUND"), rgb(255, 220, 120), rgb(255, 180, 60), 200);
  if (settings_open) settings_draw();
  if (keys_open) keys_draw();
  if (save_confirm_open) save_confirm_draw();
}

/* ------------------------------------------------------------ my levels */

static void creator_change_page(int page) {
  if (page < 0 || page > 3 || page == app.creator_page) return;
  page_warning_return_page = app.creator_page;
  app.creator_page = page;
  if ((page == 1 && !progress.custom_page2_warned) ||
      (page == 2 && !progress.custom_page3_warned)) {
    page_warning_open = true;
    page_warning_target_page = page;
    page_warning_sel = 1;
  }
}

void creator_tick(void) {
  if (attempts_open) {
    if (app_hit(K_BACK) || app_hit(K_EXE)) attempts_open = false;
    else if (app_hit(K_LEFT) && attempts_page) attempts_page--;
    else if (app_hit(K_RIGHT)) {
      unsigned max_page = 0;
      int n = app.creator_page >= 2 ? 10 : 8;
      for (int i = 0; i < n; i++) {
        int slot = app.creator_page >= 2 ? 16 + i : app.creator_page * 8 + i;
        unsigned count = progress.custom_best_count[slot];
        if (!count && progress.lv[LEVEL_COUNT + slot].normal) count = 1;
        if (count > 4 && (count - 1) / 4 > max_page) max_page = (count - 1) / 4;
      }
      if (attempts_page < max_page) attempts_page++;
    }
    return;
  }
  if (page_warning_open) {
    if (app_hit(K_LEFT)) page_warning_sel = 0;
    if (app_hit(K_RIGHT)) page_warning_sel = 1;
    if (app_hit(K_BACK)) {
      page_warning_open = false;
      app.creator_page = page_warning_return_page;
      return;
    }
    if (app_accept()) {
      page_warning_open = false;
      if (page_warning_sel == 0) {
        app.creator_page = page_warning_return_page;
      } else {
        if (page_warning_target_page == 1) progress.custom_page2_warned = true;
        if (page_warning_target_page == 2) progress.custom_page3_warned = true;
        app_save_progress();
      }
    }
    return;
  }
  if (keys_tick()) return;
  if (app_hit(K_BACK)) { app_go(SCR_MENU); return; }

  if (app.row < 0) {
    if (app.creator_page == 0 && app.sel == 3 && app_hit(K_RIGHT)) { creator_change_page(1); return; }
    if (app.creator_page == 1 && app.sel == 3 && app_hit(K_RIGHT)) { creator_change_page(2); return; }
    if (app.creator_page == 2 && app.sel == 3 && app_hit(K_RIGHT)) { creator_change_page(3); return; }
    if (app.creator_page == 1 && app.sel == 2 && app_hit(K_LEFT)) { creator_change_page(0); return; }
    if (app.creator_page == 2 && app.sel == 2 && app_hit(K_LEFT)) { creator_change_page(1); return; }
    if (app.creator_page == 3 && app.sel == 2 && app_hit(K_LEFT)) { creator_change_page(2); return; }
    if (app_hit(K_DOWN)) {
      /* Return to the EDIT button that led up to this top control. */
      app.row = creator_top_return_row[app.sel == 1 ? 1 : 0];
      app.sel = 0;
    }
    else if (app_hit(K_UP)) { app.row = app.creator_page >= 2 ? 9 : 7; app.sel = 1; }
    else if (app_hit(K_LEFT | K_RIGHT)) {
      static const uint8_t page0_order[3] = {0, 1, 3};
      static const uint8_t page1_order[4] = {0, 1, 2, 3};
      static const uint8_t page2_order[4] = {0, 1, 2, 3};
      const uint8_t *order = app.creator_page == 0 ? page0_order :
                             app.creator_page >= 2 ? page2_order : page1_order;
      int n = app.creator_page >= 1 && app.creator_page <= 2 ? 4 : 3, pos = 0;
      while (pos < n && order[pos] != app.sel) pos++;
      if (pos == n) pos = 0;
      app.sel = order[(pos + (app_hit(K_RIGHT) ? 1 : n - 1)) % n];
    }
    if (app_accept()) {
      if (app.sel == 2) creator_change_page(app.creator_page - 1);
      else if (app.sel == 3) creator_change_page(app.creator_page + 1);
      else if (app.sel == 1) { attempts_open = true; attempts_page = 0; }
      else keys_open = true;
    }
    return;
  }

  int rows = app.creator_page >= 2 ? 5 : 4;
  int column = app.row / rows;
  int vertical = (app.row % rows) * 2 + app.sel;
  if (app_hit(K_UP) && vertical == 0) {
    /* The top-left EDIT button leads to KEYS; the top-right EDIT button
       leads to the info/attempts control. Remember the exact return row. */
    int top_control = column == 0 ? 0 : 1;
    creator_top_return_row[top_control] = app.row;
    app.row = -1;
    app.sel = top_control;
    return;
  }
  if (app_hit(K_UP)) vertical--;
  if (app_hit(K_DOWN)) {
    if (vertical == rows * 2 - 1) {
      app.row = -1;
      app.sel = app.creator_page == 0 ? 3 : (app.creator_page == 1 ? 3 : 2);
      return;
    }
    vertical++;
  }
  if (app_hit(K_LEFT) && column == 0) {
    app.row = -1;
    app.sel = app.creator_page == 0 ? 3 : 2;
    return;
  }
  if (app_hit(K_RIGHT) && column == 1) {
    app.row = -1;
    app.sel = app.creator_page >= 2 ? 2 : 3;
    return;
  }
  if (app_hit(K_LEFT | K_RIGHT)) column ^= 1;
  app.row = column * rows + vertical / 2;
  app.sel = vertical % 2;

  if (app_accept()) {
    app.slot = app.creator_page >= 2 ? 16 + app.row : app.creator_page * 8 + app.row;
    if (app.sel == 0) {
      app.testing = false;
      app_go(SCR_EDITOR);
    } else if (!creator_slot_meta(app.slot)->exists || !creator_slot_meta(app.slot)->count) {
      app_notice(T("THIS LEVEL IS EMPTY"));
    } else {
      app.level = LEVEL_COUNT + app.slot;
      app.practice = false;
      app.testing = false;
      app_go(SCR_PLAY);
    }
  }
}

uint32_t creator_pointer(int x, int y) {
  if (keys_open) return K_OK;
  if (attempts_open) {
    if (y >= 195 && x < 85) return K_LEFT;
    if (y >= 195 && x > 235) return K_RIGHT;
    return K_EXE;
  }
  if (page_warning_open) {
    page_warning_sel = x < 160 ? 0 : 1;
    return K_OK;
  }
  if (y < 42 && x < 52) return K_BACK;
  if (y < 42 && x >= 235 && x <= 280) { app.row = -1; app.sel = 0; return K_OK; }
  if (y < 42 && x > 282) { app.row = -1; app.sel = 1; return K_OK; }
  if (y >= 214 && y <= 239) {
    if (x < 55 && app.creator_page >= 1) { app.row = -1; app.sel = 2; return K_OK; }
    if (x > 265 && app.creator_page <= 2) { app.row = -1; app.sel = 3; return K_OK; }
  }
  if (y >= 44 && y < 212) {
    int rows = app.creator_page >= 2 ? 5 : 4;
    int col = x >= 160 ? 1 : 0;
    int row = app.creator_page >= 2 ? (y - 48) / 32 : (y - 44) / 42;
    if (row >= 0 && row < rows) {
      app.row = col * rows + row;
      int local_y = y - (app.creator_page >= 2 ? 48 + row * 32 : 44 + row * 42);
      int edit_y = app.creator_page >= 2 ? 8 : 9;
      int play_y = app.creator_page >= 2 ? 23 : 28;
      if (x >= (col ? 270 : 118) && local_y >= edit_y - 5 && local_y <= edit_y + 8) app.sel = 0;
      else if (x >= (col ? 270 : 118) && local_y >= play_y - 5 && local_y <= play_y + 9) app.sel = 1;
      else app.sel = x >= (col ? 300 : 150) ? 1 : 0;
      return K_OK;
    }
  }
  return 0;
}

void creator_draw(void) {
  ui_gradient_bg(rgb(0, 102, 255));
  gfx_sprite(SPR_ARROW_BACK, 22, 26, 0, 0xffff, 256, BLEND_NORMAL);
  gfx_round_rect(8, 42, 304, 170, 4, 0, 256);
  gfx_vgrad(10, 44, 4, 166, rgb(190, 242, 72), rgb(80, 150, 30));
  gfx_vgrad(306, 44, 4, 166, rgb(190, 242, 72), rgb(80, 150, 30));
  ui_top_bar(34, false);
  ui_title(FONT_BIG, 160, 30, app.creator_page >= 2 ? T("TOP 10") : T("MY LEVELS"));
  if (app.creator_page == 2)
    gfx_text_center(FONT_SMALL, 160, 42, T("THE CALCLIST"), rgb(255, 230, 190), rgb(255, 230, 190), 256);
  else if (app.creator_page == 3)
    gfx_text_center(FONT_SMALL, 160, 42, T("THE IMPOSSIBLE CALCLIST"), rgb(255, 230, 190), rgb(255, 230, 190), 256);
  int rows = app.creator_page >= 2 ? 5 : 4;
  int entries = app.creator_page >= 2 ? 10 : 8;
  for (int i = 0; i < entries; i++) {
    int slot = app.creator_page >= 2 ? 16 + i : app.creator_page * 8 + i;
    int col = i / rows, row = i % rows;
    int x = col ? 162 : 10;
    int y = app.creator_page >= 2 ? 48 + row * 32 : 44 + row * 42;
    int card_h = app.creator_page >= 2 ? 32 : 40;
    color_t c = row & 1 ? rgb(161, 88, 44) : rgb(194, 114, 62);
    gfx_fill(x, y, 148, card_h, c);
    gfx_fill(x, y + card_h - 1, 148, 1, rgb(120, 60, 30));
    const CustomMeta *m = creator_slot_meta(slot);
    gfx_text(FONT_SMALL, x + 5, y + (app.creator_page >= 2 ? 11 : 13), creator_slot_name(slot), 0xffff, 0xffff, 256);
    if (app.creator_page < 2) {
      bool remote_top10 = app.creator_page >= 2;
      bool official = remote_top10 || (progress.custom_official_mask & (1u << slot)) != 0;
      bool has_rating = official || m->stars_enabled;
      if (has_rating) {
        unsigned rating = remote_top10 ? m->stars :
                          (official ? progress.custom_official_stars[slot] : m->stars);
        int sx = remote_top10 ? x + 111 :
                 x + 5 + gfx_text_width(FONT_SMALL, slot_names[slot]) + 11;
        if (sx + 22 <= x + 148) {
          gfx_sprite(official ? SPR_STAR_UI_GOLD : SPR_STAR_UI, sx, y + 9, 0, 0xffff, 256, BLEND_NORMAL);
          char rating_text[8];
          gfx_format_uint(rating_text, rating);
          gfx_text(FONT_SMALL, sx + 10, y + 13, rating_text,
                   official ? rgb(255, 220, 30) : 0xffff,
                   official ? rgb(255, 180, 0) : 0xffff, 256);
        }
      }
    }
    char buf[24];
    int n = gfx_format_uint(buf, m->exists ? m->count : 0);
    memcpy(buf + n, T(" OBJ"), strlen(T(" OBJ")) + 1);
    gfx_text(FONT_SMALL, x + 5, y + (app.creator_page >= 2 ? 25 : 31), buf, rgb(255, 230, 190), rgb(255, 230, 190), 256);
    const LevelStat *st = &progress.lv[LEVEL_COUNT + slot];
    if (m->exists && m->count) {
      n = gfx_format_uint(buf, st->normal);
      memcpy(buf + n, "%", 2);
      gfx_text(FONT_SMALL, x + 63, y + (app.creator_page >= 2 ? 25 : 31), buf, 0xffff, 0xffff, 256);
    }
    bool selected = app.row == i;
    bool rated = slot >= 16 || (progress.custom_official_mask & (1u << slot)) != 0;
    int edit_style = app.creator_page >= 2 ? (app.creator_page == 3 ? BTN_BLACK : BTN_YELLOW) : (app.creator_page ? BTN_RED : BTN_GREEN);
    int play_style = app.creator_page >= 2 ? (app.creator_page == 3 ? BTN_RED : BTN_CHERRI) : (app.creator_page ? BTN_PURPLE : BTN_CYAN);
    int edit_y = app.creator_page >= 2 ? y + 8 : y + 9;
    int play_y = app.creator_page >= 2 ? y + 23 : y + 28;
    int button_h = app.creator_page >= 2 ? 14 : 17;
    int button_x = x + (app.creator_page >= 2 ? 120 : 127);
    int button_w = 38;
    ui_text_button(button_x, edit_y, button_w, button_h, rated ? T("VIEW") : T("EDIT"), edit_style,
                   selected && app.sel == 0 ? 1.12f : 1);
    ui_text_button(button_x, play_y, button_w, button_h, T("PLAY"), play_style,
                   selected && app.sel == 1 ? 1.12f : 1);
  }
  gfx_round_rect(8, 216, 304, 18, 3, 0, 256);
  gfx_vgrad(10, 217, 300, 14, rgb(190, 242, 72), rgb(80, 150, 30));
  gfx_text_center(FONT_SMALL, 160, 229, T("ARROWS: MOVE    OK: SELECT"), 0xffff, 0xffff, 256);
  if (app.creator_page >= 1) {
    color_t left_col = app.row < 0 && app.sel == 2 ? rgb(255, 255, 0) : 0xffff;
    if (app.row < 0 && app.sel == 2) gfx_disc(22 * 16, 225 * 16, 7 * 16, rgb(255, 255, 0), 90, BLEND_NORMAL);
    gfx_sprite_ex(SPR_NAV_ARROW, 22 * 16, 226 * 16, 0,
                   app.row < 0 && app.sel == 2 ? 165 : 147, XF_FLIPX, left_col, 256, BLEND_NORMAL);
  }
  if (app.creator_page <= 2) {
    color_t right_col = app.row < 0 && app.sel == 3 ? rgb(255, 255, 0) : 0xffff;
    if (app.row < 0 && app.sel == 3) gfx_disc(298 * 16, 225 * 16, 9 * 16, rgb(255, 255, 0), 90, BLEND_NORMAL);
    gfx_sprite_ex(SPR_NAV_ARROW, 298 * 16, 226 * 16, 0,
                   app.row < 0 && app.sel == 3 ? 165 : 147, 0, right_col, 256, BLEND_NORMAL);
  }
  ui_text_button(248, 26, 58, 20, T("KEYS"), app.row < 0 && app.sel == 0 ? BTN_GREEN : BTN_GRAY,
                 app.row < 0 && app.sel == 0 ? 1.12f : 1);
  {
    float scale = app.row < 0 && app.sel == 1 ? 1.12f : 1.0f;
    int w = (int)(22 * scale), h = (int)(20 * scale);
    int x = 298 - w / 2, y = 26 - h / 2;
    gfx_round_rect(x + 1, y + 2, w, h, 6, 0, 110);
    gfx_round_rect(x, y, w, h, 6, 0, 256);
    gfx_vgrad(x + 2, y + 2, w - 4, h - 4,
              app.row < 0 && app.sel == 1 ? rgb(145, 245, 125) : rgb(130, 215, 255),
              app.row < 0 && app.sel == 1 ? rgb(35, 165, 65) : rgb(35, 135, 205));
    gfx_blend(x + 5, y + 3, w - 10, 2, 0xffff, 90);
    gfx_text_center(FONT_SMALL, 298, 31, "i", 0xffff, 0xffff, 256);
  }
  if (keys_open) keys_draw();
  if (attempts_open) {
    int rows = app.creator_page >= 2 ? 5 : 4;
    int entries = rows * 2;
    unsigned max_page = 0;
    for (int i = 0; i < entries; i++) {
      int slot = app.creator_page >= 2 ? 16 + i : app.creator_page * 8 + i;
      unsigned n = progress.custom_best_count[slot];
      if (!n && progress.lv[LEVEL_COUNT + slot].normal) n = 1;
      if (n > 4 && (n - 1) / 4 > max_page) max_page = (n - 1) / 4;
    }
    ui_dim(180);
    ui_window_blue(12, 17, 296, 206);
    ui_title(FONT_BIG, 160, 34, T("LEVEL ATTEMPTS"));
    for (int i = 0; i < entries; i++) {
      int slot = app.creator_page == 2 ? 16 + i : app.creator_page * 8 + i;
      int col = i / rows, row = i % rows;
      int x = 20 + col * 140;
      int y = app.creator_page >= 2 ? 47 + row * 31 : 49 + row * 39;
      int h = app.creator_page >= 2 ? 27 : 35;
      gfx_round_rect(x, y, 132, h, 4, rgb(35, 70, 105), 256);
      gfx_round_rect(x + 1, y + 1, 130, h - 2, 3, rgb(65, 115, 155), 256);
      int name_y = y + (app.creator_page >= 2 ? 7 : 10);
      int progress_y = y + (app.creator_page >= 2 ? 24 : 26);
      gfx_text(FONT_SMALL, x + 6, name_y, creator_slot_name(slot), 0xffff, 0xffff, 256);
      char attempts_text[16];
      gfx_format_uint(attempts_text, progress.lv[LEVEL_COUNT + slot].attempts);
      gfx_text_right(FONT_SMALL, x + 126, name_y, attempts_text,
                     rgb(190, 235, 255), rgb(190, 235, 255), 256);
      char history_text[48];
      unsigned n = progress.custom_best_count[slot];
      unsigned used = 0;
      unsigned offset = attempts_page * 4;
      for (unsigned j = offset; j < n && j < offset + 4; j++) {
        if (used) { history_text[used++] = ','; history_text[used++] = ' '; }
        used += (unsigned)gfx_format_uint(history_text + used, progress.custom_best_history[slot][j]);
        history_text[used++] = '%';
      }
      if (!n && progress.lv[LEVEL_COUNT + slot].normal) {
        used = (unsigned)gfx_format_uint(history_text, progress.lv[LEVEL_COUNT + slot].normal);
        history_text[used++] = '%';
      }
      history_text[used] = 0;
      if (!used && !n && !progress.lv[LEVEL_COUNT + slot].normal) strcpy(history_text, T("NO BEST YET"));
      else if (!used) strcpy(history_text, "-");
      gfx_text(FONT_SMALL, x + 6, progress_y, history_text,
               rgb(205, 235, 255), rgb(205, 235, 255), 256);
    }
    if (max_page) {
      char page_text[16];
      gfx_format_uint(page_text, attempts_page + 1);
      unsigned n = strlen(page_text);
      page_text[n++] = '/';
      gfx_format_uint(page_text + n, max_page + 1);
      gfx_text_center(FONT_SMALL, 160, 211, page_text, rgb(225, 240, 255), rgb(225, 240, 255), 230);
      gfx_text_center(FONT_SMALL, 160, 222, T("LEFT / RIGHT: HISTORY    EXE / BACK: CLOSE"),
                      rgb(225, 240, 255), rgb(225, 240, 255), 230);
    } else {
      gfx_text_center(FONT_SMALL, 160, 217, T("EXE / BACK: CLOSE"), rgb(225, 240, 255), rgb(225, 240, 255), 230);
    }
  }
  if (page_warning_open) {
    ui_dim(180);
    ui_window_blue(20, 61, 280, 118);
    ui_title(FONT_BIG, 160, 82, T("WARNING"));
    if (page_warning_target_page >= 2) {
      gfx_text_center(FONT_SMALL, 160, 103, T("THE TOP 10 PAGE USES 10 EXTRA"), 0xffff, 0xffff, 256);
      gfx_text_center(FONT_SMALL, 160, 118, T("LEVEL SLOTS AND MAY USE MORE"), 0xffff, 0xffff, 256);
      gfx_text_center(FONT_SMALL, 160, 133, T("CALCULATOR STORAGE."), 0xffff, 0xffff, 256);
    } else {
      gfx_text_center(FONT_SMALL, 160, 104, T("ADDING A SECOND PAGE COULD"), 0xffff, 0xffff, 256);
      gfx_text_center(FONT_SMALL, 160, 119, T("POTENTIALLY LOWER LEVEL STORAGE!"), 0xffff, 0xffff, 256);
      gfx_text_center(FONT_SMALL, 160, 134, T("USE THESE SLOTS CAREFULLY."), 0xffff, 0xffff, 256);
    }
    ui_text_button(108, 160, 88, 22, T("GO BACK"), BTN_GRAY, page_warning_sel == 0 ? 1.12f : 1);
    ui_text_button(212, 160, 88, 22, T("OKAY"), BTN_GREEN, page_warning_sel == 1 ? 1.12f : 1);
  }
}
