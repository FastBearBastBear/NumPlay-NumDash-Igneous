/* Progress, settings and custom levels: saves of NumPlay's (platform glue, at the end), or on a computer records of
 * a buffer laid out as Epsilon's.
 *
 * Epsilon caches a pointer to the last record it looked up, so moving a
 * record behind its back could make it read or write the wrong bytes after
 * NumDash exits. Records are therefore only ever appended, rewritten in
 * place with the same size, or resized when they are the very last one. */
#include "save.h"
#include <string.h>
#include "platform.h"

uint32_t nd_crc32(const uint8_t *p, size_t n) {
  uint32_t c = ~0u;
  while (n--) {
    c ^= *p++;
    for (int j = 0; j < 8; j++) c = (c >> 1) ^ (0xedb88320u & (0u - (c & 1)));
  }
  return ~c;
}
static unsigned rd16(const uint8_t *p) { return p[0] | (unsigned)p[1] << 8; }
static uint32_t rd32(const uint8_t *p) { return rd16(p) | (uint32_t)rd16(p + 2) << 16; }
static void wr16(uint8_t *p, unsigned v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
static void wr32(uint8_t *p, uint32_t v) { wr16(p, v & 0xffff); wr16(p + 2, v >> 16); }

/* ------------------------------------------------------------ progress */

bool progress_set_official_rating(Progress *p, unsigned slot, unsigned stars) {
  if (!p || slot >= CUSTOM_SLOTS || stars > 255) return false;
  uint32_t bit = (uint32_t)(1u << slot);
  if (!stars) {
    p->custom_official_mask &= ~bit;
    p->custom_official_stars[slot] = 0;
  } else {
    p->custom_official_mask |= bit;
    p->custom_official_stars[slot] = (uint8_t)stars;
  }
  return true;
}

void progress_defaults(Progress *p) {
  memset(p, 0, sizeof(*p));
  p->color1 = 0;
  p->color2 = 3;
  p->options = OPT_PERCENT | OPT_BAR;
  p->editor_scroll_reset = true;
  p->flash_noclip = true;
  p->fast_reset = false;
}

/* numdash.nds remains compatible with the original three custom slots. The
   other 23 custom slots and extended rating/claim state live in numdash.ndc. */
/* NDC6 adds ten Top 10 slots and widens the per-slot rating/claim masks. */
#define CUSTOM_EXTRA_BYTES (16 + (CUSTOM_SLOTS - PROGRESS_CUSTOM_SLOTS) * 11 + 40 + CUSTOM_SLOTS * 101)
#define CUSTOM_EXTRA_V5_BYTES (16 + (16 - PROGRESS_CUSTOM_SLOTS) * 11 + 24)
static void custom_extra_encode(const Progress *p, uint8_t out[CUSTOM_EXTRA_BYTES]) {
  memset(out, 0, CUSTOM_EXTRA_BYTES);
  memcpy(out, "NDC7", 4);
  out[8] = 7;
  wr32(out + 12, p->practice_attempts);
  uint8_t *q = out + 16;
  for (int i = PROGRESS_CUSTOM_SLOTS; i < CUSTOM_SLOTS; i++, q += 11) {
    const LevelStat *v = &p->lv[LEVEL_COUNT + i];
    q[0] = v->normal; q[1] = v->practice; q[2] = v->coins;
    wr32(q + 3, v->attempts); wr32(q + 7, v->jumps);
  }
  wr32(q, p->custom_star_claimed);
  wr32(q + 4, p->custom_gold_claimed);
  q[8] = p->custom_gold_stars;
  wr32(q + 9, p->custom_official_mask);
  memcpy(q + 13, p->custom_official_stars, CUSTOM_SLOTS);
  q[39] = (p->custom_page2_warned ? 1 : 0) | (p->more_deco_blocks ? 2 : 0) |
          (p->cherri_unlocked ? 4 : 0) | (p->custom_page3_warned ? 8 : 0);
  uint8_t *history = q + 40;
  for (int i = 0; i < CUSTOM_SLOTS; i++, history += 101) {
    unsigned n = p->custom_best_count[i] > 100 ? 100 : p->custom_best_count[i];
    history[0] = (uint8_t)n;
    memcpy(history + 1, p->custom_best_history[i], n);
  }
  wr32(out + 4, nd_crc32(out + 8, CUSTOM_EXTRA_BYTES - 8));
}
static bool custom_extra_decode(Progress *p, const uint8_t *in, size_t len) {
  const size_t v1_size = 40, v2_size = 67, v3_size = 71, v4_size = 82;
  const size_t v5_size = CUSTOM_EXTRA_V5_BYTES;
  const size_t v6_size = 16 + (CUSTOM_SLOTS - PROGRESS_CUSTOM_SLOTS) * 11 + 40;
  const size_t v7_size = CUSTOM_EXTRA_BYTES;
  bool v1 = len >= v1_size && !memcmp(in, "NDC1", 4) && in[8] == 1 && rd32(in + 4) == nd_crc32(in + 8, v1_size - 8);
  bool v2 = len >= v2_size && !memcmp(in, "NDC2", 4) && in[8] == 2 && rd32(in + 4) == nd_crc32(in + 8, v2_size - 8);
  bool v3 = len >= v3_size && !memcmp(in, "NDC3", 4) && in[8] == 3 && rd32(in + 4) == nd_crc32(in + 8, v3_size - 8);
  bool v4 = len >= v4_size && !memcmp(in, "NDC4", 4) && in[8] == 4 && rd32(in + 4) == nd_crc32(in + 8, v4_size - 8);
  bool v5 = len >= v5_size && !memcmp(in, "NDC5", 4) && in[8] == 5 && rd32(in + 4) == nd_crc32(in + 8, v5_size - 8);
  bool v6 = len >= v6_size && !memcmp(in, "NDC6", 4) && in[8] == 6 && rd32(in + 4) == nd_crc32(in + 8, v6_size - 8);
  bool v7 = len >= v7_size && !memcmp(in, "NDC7", 4) && in[8] == 7 && rd32(in + 4) == nd_crc32(in + 8, v7_size - 8);
  if (!v1 && !v2 && !v3 && !v4 && !v5 && !v6 && !v7) return false;
  bool has_practice = v3 || v4 || v5 || v6 || v7;
  int old_slots = v1 ? 5 : (v2 || v3 || v4) ? 8 : v5 ? 16 : CUSTOM_SLOTS;
  const uint8_t *q = in + (has_practice ? 16 : 12);
  for (int i = PROGRESS_CUSTOM_SLOTS; i < old_slots; i++, q += 11)
    if (q[0] > 100 || q[1] > 100 || q[2] > 7) return false;
  p->practice_attempts = has_practice ? rd32(in + 12) : 0;
  q = in + (has_practice ? 16 : 12);
  for (int i = PROGRESS_CUSTOM_SLOTS; i < old_slots; i++, q += 11) {
    LevelStat *v = &p->lv[LEVEL_COUNT + i];
    v->normal = q[0]; v->practice = q[1]; v->coins = q[2];
    v->attempts = rd32(q + 3); v->jumps = rd32(q + 7);
  }
  if (v4) {
    q = in + v3_size;
    p->custom_gold_claimed = q[0];
    p->custom_gold_stars = q[1];
    p->custom_official_mask = q[2];
    memcpy(p->custom_official_stars, q + 3, 8);
    for (int i = 0; i < 8; i++)
      if ((p->custom_official_mask & (1u << i)) && !p->custom_official_stars[i]) return false;
  }
  if (v5) {
    q = in + 16 + (16 - PROGRESS_CUSTOM_SLOTS) * 11;
    p->custom_star_claimed = rd16(q);
    p->custom_gold_claimed = rd16(q + 2);
    p->custom_gold_stars = q[4];
    p->custom_official_mask = rd16(q + 5);
    memcpy(p->custom_official_stars, q + 7, 16);
    for (int i = 0; i < 16; i++)
      if ((p->custom_official_mask & (1u << i)) && !p->custom_official_stars[i]) return false;
    p->custom_page2_warned = (q[23] & 1) != 0;
    p->more_deco_blocks = (q[23] & 2) != 0;
    p->cherri_unlocked = (q[23] & 4) != 0;
  }
  if (v6 || v7) {
    q = in + 16 + (CUSTOM_SLOTS - PROGRESS_CUSTOM_SLOTS) * 11;
    p->custom_star_claimed = rd32(q);
    p->custom_gold_claimed = rd32(q + 4);
    p->custom_gold_stars = q[8];
    p->custom_official_mask = rd32(q + 9);
    memcpy(p->custom_official_stars, q + 13, CUSTOM_SLOTS);
    for (int i = 0; i < CUSTOM_SLOTS; i++)
      if ((p->custom_official_mask & (1u << i)) && !p->custom_official_stars[i]) return false;
    p->custom_page2_warned = (q[39] & 1) != 0;
    p->more_deco_blocks = (q[39] & 2) != 0;
    p->cherri_unlocked = (q[39] & 4) != 0;
    p->custom_page3_warned = (q[39] & 8) != 0;
  }
  if (v7) {
    const uint8_t *history = in + 16 + (CUSTOM_SLOTS - PROGRESS_CUSTOM_SLOTS) * 11 + 40;
    for (int i = 0; i < CUSTOM_SLOTS; i++, history += 101) {
      unsigned n = history[0];
      if (n > 100) return false;
      for (unsigned j = 0; j < n; j++) {
        if (!history[j + 1] || history[j + 1] > 100 ||
            (j && history[j + 1] <= history[j])) return false;
      }
      p->custom_best_count[i] = (uint8_t)n;
      memcpy(p->custom_best_history[i], history + 1, n);
    }
  }
  return true;
}

#if ND_EXTRA_LEVELS
/* NumDash.nwa's other levels keep their stats in numdash.ndx: numdash.nds
   stays as NumPlay's NumDash writes it (its twelve levels, then the custom
   slots), so either reads the other's saves. The last level played, as
   numdash.nds holds it (0 for one of the other levels). */
static uint8_t main_last(const Progress *p) {
  unsigned l = p->last_level;
  return (uint8_t)(l < LEVEL_BASE ? l : l >= LEVEL_COUNT ? l - LEVEL_COUNT + LEVEL_BASE : 0);
}
#endif
void progress_encode(const Progress *p, uint8_t out[PROGRESS_BYTES]) {
  _Static_assert(12 + (LEVEL_BASE + PROGRESS_CUSTOM_SLOTS) * 11 + 12 <= PROGRESS_BYTES, "progress record too small");
  memset(out, 0, PROGRESS_BYTES);
  memcpy(out, "NDS1", 4);
  out[8] = 2;
  out[9] = LEVEL_BASE;
  out[10] = PROGRESS_CUSTOM_SLOTS;
  uint8_t *q = out + 12;
  for (int i = 0; i < LEVEL_BASE + PROGRESS_CUSTOM_SLOTS; i++, q += 11) {
#if ND_EXTRA_LEVELS
    const LevelStat *s = &p->lv[i < LEVEL_BASE ? i : i - LEVEL_BASE + LEVEL_COUNT];
#else
    const LevelStat *s = &p->lv[i];
#endif
    q[0] = s->normal; q[1] = s->practice; q[2] = s->coins;
    wr32(q + 3, s->attempts);
    wr32(q + 7, s->jumps);
  }
  wr32(q, p->attempts); wr32(q + 4, p->jumps);
#if ND_EXTRA_LEVELS
  q[8] = p->color1; q[9] = p->color2; q[10] = p->options; q[11] = main_last(p);
#else
  q[8] = p->color1; q[9] = p->color2; q[10] = p->options; q[11] = p->last_level;
#endif
  out[189] = (uint8_t)p->custom_star_claimed;
  out[190] = p->custom_stars;
  uint8_t settings = p->editor_scroll_reset ? (p->flash_noclip ? 1 : 3) : (p->flash_noclip ? 2 : 4);
  out[PROGRESS_BYTES - 1] = (uint8_t)(settings + (p->fast_reset ? 4 : 0));
  wr32(out + 4, nd_crc32(out + 8, PROGRESS_BYTES - 8));
}

bool progress_decode(Progress *p, const uint8_t *in, size_t len) {
  if (len < PROGRESS_BYTES || memcmp(in, "NDS1", 4) || rd32(in + 4) != nd_crc32(in + 8, PROGRESS_BYTES - 8)) return false;
  /* A save from a release with fewer levels keeps its stats: the custom
     slots follow the built-in levels, so they move up. */
  int levels = in[9], stride = in[8] == 1 ? 12 : 11, a = stride - 8;
  if (in[8] < 1 || in[8] > 2 || levels == 0 || levels > LEVEL_COUNT || in[10] != PROGRESS_CUSTOM_SLOTS ||
      12 + (levels + PROGRESS_CUSTOM_SLOTS) * stride + 12 > PROGRESS_BYTES) return false;
  const uint8_t *q = in + 12;
  for (int i = 0; i < levels + PROGRESS_CUSTOM_SLOTS; i++, q += stride)
    if (q[0] > 100 || q[1] > 100 || q[2] > 7) return false;
  progress_defaults(p);
  q = in + 12;
  for (int i = 0; i < levels + PROGRESS_CUSTOM_SLOTS; i++, q += stride) {
    LevelStat *s = &p->lv[i < levels ? i : i - levels + LEVEL_COUNT];
    s->normal = q[0]; s->practice = q[1]; s->coins = q[2];
    s->attempts = rd32(q + a);
    s->jumps = rd32(q + a + 4);
  }
  p->attempts = rd32(q); p->jumps = rd32(q + 4);
  p->color1 = q[8] < 42 ? q[8] : 0;
  p->color2 = q[9] < 42 ? q[9] : 3;
  p->options = q[10];
  uint8_t settings = in[PROGRESS_BYTES - 1];
  p->fast_reset = settings >= 5;
  if (p->fast_reset) settings = (uint8_t)(settings - 4);
  p->editor_scroll_reset = settings != 2 && settings != 4;
  p->flash_noclip = settings != 3 && settings != 4;
  p->custom_star_claimed = in[189];
  p->custom_stars = in[190];
  int last = q[11] < levels ? q[11] : q[11] - levels + LEVEL_COUNT;
  p->last_level = q[11] < levels + CUSTOM_SLOTS ? (uint8_t)last : 0;
  return true;
}

#if ND_EXTRA_LEVELS
/* numdash.ndx: "NDX1", CRC, version, level count, the last level byte of the
   numdash.nds written with it and the last level played if it is one of
   these, then 11 bytes per level as in numdash.nds. */
void extra_encode(const Progress *p, uint8_t out[EXTRA_BYTES]) {
  _Static_assert(12 + (LEVEL_COUNT - LEVEL_BASE) * 11 <= EXTRA_BYTES, "extra record too small");
  memset(out, 0, EXTRA_BYTES);
  memcpy(out, "NDX1", 4);
  out[8] = 1;
  out[9] = LEVEL_COUNT - LEVEL_BASE;
  out[10] = main_last(p);
  out[11] = p->last_level >= LEVEL_BASE && p->last_level < LEVEL_COUNT ? p->last_level : 0xff;
  uint8_t *q = out + 12;
  for (int i = LEVEL_BASE; i < LEVEL_COUNT; i++, q += 11) {
    const LevelStat *s = &p->lv[i];
    q[0] = s->normal; q[1] = s->practice; q[2] = s->coins;
    wr32(q + 3, s->attempts);
    wr32(q + 7, s->jumps);
  }
  wr32(out + 4, nd_crc32(out + 8, EXTRA_BYTES - 8));
}

bool extra_decode(Progress *p, const uint8_t *in, size_t len) {
  if (len < EXTRA_BYTES || memcmp(in, "NDX1", 4) || rd32(in + 4) != nd_crc32(in + 8, EXTRA_BYTES - 8) || in[8] != 1 ||
      12 + in[9] * 11 > EXTRA_BYTES) return false;
  int n = in[9] < LEVEL_COUNT - LEVEL_BASE ? in[9] : LEVEL_COUNT - LEVEL_BASE;
  const uint8_t *q = in + 12;
  for (int i = 0; i < n; i++, q += 11)
    if (q[0] > 100 || q[1] > 100 || q[2] > 7) return false;
  q = in + 12;
  for (int i = 0; i < n; i++, q += 11) {
    LevelStat *s = &p->lv[LEVEL_BASE + i];
    s->normal = q[0]; s->practice = q[1]; s->coins = q[2];
    s->attempts = rd32(q + 3);
    s->jumps = rd32(q + 7);
  }
  /* the last level played, unless NumPlay's NumDash has played another since */
  if (in[11] >= LEVEL_BASE && in[11] < LEVEL_BASE + n && in[10] == main_last(p)) p->last_level = in[11];
  return true;
}
#endif

/* ------------------------------------------------------------ custom levels */

static size_t put_varint(uint8_t *out, size_t pos, size_t cap, uint32_t v) {
  do {
    if (pos >= cap) return 0;
    out[pos++] = (uint8_t)((v & 127) | (v > 127 ? 128 : 0));
    v >>= 7;
  } while (v);
  return pos;
}
static bool get_varint(const uint8_t *in, size_t len, size_t *pos, uint32_t *v) {
  uint32_t r = 0;
  for (int shift = 0; shift < 21; shift += 7) {
    if (*pos >= len) return false;
    uint8_t b = in[(*pos)++];
    r |= (uint32_t)(b & 127) << shift;
    if (!(b & 128)) { *v = r; return true; }
  }
  return false;
}

size_t custom_encode(const LObj *objs, unsigned count, const CustomMeta *m, uint8_t *out, size_t cap) {
  if (cap < 24 || count > CUSTOM_MAX || m->stars > 30 || m->thumbnail_x > 2100 || m->thumbnail_y > 39) return 0;
  memcpy(out, "NDL5", 4);
  wr16(out + 10, count);
  wr16(out + 12, m->end_x);
  wr16(out + 14, m->theme);
  out[16] = m->flags;
  out[17] = m->stars_enabled ? 1 : 0;
  out[18] = m->stars;
  out[19] = m->thumbnail_camera_set ? 1 : 0;
  wr16(out + 20, m->thumbnail_x);
  wr16(out + 22, m->thumbnail_y);
  size_t n = 24;
  int px = 0, py = 0;
  for (unsigned i = 0; i < count; i++) {
    const LObj *o = &objs[i];
    if (o->x < px || !o->type || o->type >= OT_COUNT || (o->xf & 0xf0)) return 0;
    int dy = o->y - py;
    n = put_varint(out, n, cap, (uint32_t)(o->x - px));
    if (n) n = put_varint(out, n, cap, dy >= 0 ? (uint32_t)dy * 2 : (uint32_t)(-dy) * 2 - 1);
    if (!n || n + 3 > cap) return 0;
    wr16(out + n, o->type);
    n += 2;
    out[n++] = o->xf;
    px = o->x;
    py = o->y;
  }
  wr16(out + 8, (unsigned)(n - 24));
  wr32(out + 4, nd_crc32(out + 8, n - 8));
  return n;
}

bool custom_decode(const uint8_t *in, size_t len, LObj *objs, unsigned cap, CustomMeta *m) {
  if (len < 16 || (memcmp(in, "NDL1", 4) && memcmp(in, "NDL2", 4) && memcmp(in, "NDL3", 4) && memcmp(in, "NDL4", 4) && memcmp(in, "NDL5", 4))) return false;
  bool v2 = memcmp(in, "NDL1", 4) != 0;
  bool v3 = !memcmp(in, "NDL3", 4) || !memcmp(in, "NDL4", 4) || !memcmp(in, "NDL5", 4);
  bool v4 = !memcmp(in, "NDL4", 4) || !memcmp(in, "NDL5", 4);
  bool v5 = !memcmp(in, "NDL5", 4);
  size_t header = v5 ? 24 : v4 ? 19 : v3 ? 17 : 16;
  if (len < header) return false;
  size_t n = header + rd16(in + 8);
  unsigned count = rd16(in + 10);
  if (n > len || rd32(in + 4) != nd_crc32(in + 8, n - 8) || count > CUSTOM_MAX || count > cap) return false;
  size_t pos = header;
  int x = 0, y = 0;
  for (unsigned i = 0; i < count; i++) {
    uint32_t dx, zy;
    if (!get_varint(in, n, &pos, &dx) || !get_varint(in, n, &pos, &zy) || pos + (v2 ? 3 : 2) > n) return false;
    x += (int)dx;
    y += (zy & 1) ? -(int)((zy + 1) / 2) : (int)(zy / 2);
    uint16_t type = v2 ? (uint16_t)rd16(in + pos) : in[pos];
    pos += v2 ? 2 : 1;
    uint8_t xf = in[pos++];
    /* Old NDL uploads can contain serialized slab type 389, which is outside
       the current object table. Normalize it before range validation so the
       calculator and browser Port both render it as the ordinary black plank. */
    if (type == 389 || (type >= OT_SLAB0 && type <= OT_SLAB3)) type = OT_PLANK;
    if (x > 0xffff || y < -600 || y > 3000 || !type || type >= OT_COUNT || (xf & 0xf0)) return false;
    objs[i] = (LObj){(uint16_t)x, (int16_t)y, type, xf};
  }
  if (pos != n) return false;
  m->count = (uint16_t)count;
  m->end_x = (uint16_t)rd16(in + 12);
  m->theme = v3 ? (uint16_t)rd16(in + 14) : in[14];
  m->flags = v3 ? in[16] : in[15];
  m->stars_enabled = v4 && in[17] != 0;
  m->stars = v4 && in[18] <= 30 ? in[18] : 0;
  m->thumbnail_camera_set = v5 && in[19] != 0;
  m->thumbnail_x = v5 ? (uint16_t)rd16(in + 20) : 0;
  m->thumbnail_y = v5 ? (uint16_t)rd16(in + 22) : 0;
  if (v5 && (in[19] > 1 || m->thumbnail_x > 2100 || m->thumbnail_y > 39)) return false;
  m->exists = true;
  return true;
}

/* ------------------------------------------------------------ legacy saves */

static uint16_t type_for_gd(unsigned id) {
  for (unsigned t = 1; t < OT_COUNT; t++) if (objdefs[t].gd_id == id) return (uint16_t)t;
  return 0;
}

bool legacy_decode(const uint8_t *in, size_t size, Progress *p, LObj *objs, unsigned cap, unsigned counts[CUSTOM_SLOTS],
                   CustomMeta metas[CUSTOM_SLOTS]) {
  if (size < 108) return false;
  bool v2 = !memcmp(in, "NDASH002", 8);
  if (!v2 && memcmp(in, "NDASH003", 8)) return false;
  if (rd32(in + 8) != size || nd_crc32(in + 16, size - 16) != rd32(in + 12)) return false;
  unsigned stride = v2 ? 12 : 8;
  for (size_t n = 16; n < 86; n += 7) if (in[n] > 100 || in[n + 1] > 100 || in[n + 2] > 3) return false;
  progress_defaults(p);
  /* The first four built-in levels are unchanged; the old 5-7 were others. */
  for (int i = 0; i < 4; i++) {
    const uint8_t *q = in + 16 + i * 7;
    p->lv[i].normal = q[0];
    p->lv[i].practice = q[1];
    p->lv[i].coins = (uint8_t)((1u << q[2]) - 1);
    p->lv[i].attempts = rd32(q + 3);
  }
  for (int i = 0; i < 10; i++) p->attempts += rd32(in + 16 + i * 7 + 3);
  if (!(v2 ? 1 : in[87])) p->options &= (uint8_t)~OPT_PERCENT;
  if (in[88]) p->options |= OPT_FPS;
  size_t n = 90;
  unsigned used = 0;
  memset(counts, 0, sizeof(unsigned) * CUSTOM_SLOTS);
  memset(metas, 0, sizeof(CustomMeta) * CUSTOM_SLOTS);
  for (int s = 0; s < PROGRESS_CUSTOM_SLOTS; s++) {
    if (n + 6 > size) return false;
    unsigned count = rd16(in + n), length = rd16(in + n + 2);
    metas[s] = (CustomMeta){.end_x = (uint16_t)length, .theme = in[n + 4], .exists = count > 0};
    counts[s] = 0;
    n += 6;
    for (unsigned j = 0; j < count; j++, n += stride) {
      if (n + stride > size) return false;
      int x = (int16_t)rd16(in + n), y = (int16_t)rd16(in + n + 2);
      uint16_t t = type_for_gd(rd16(in + n + 4));
      if (!t || x < 0 || used >= cap) continue;
      objs[used++] = (LObj){(uint16_t)x, (int16_t)y, t, (uint8_t)(in[n + 6] & 3)};
      counts[s]++;
    }
    metas[s].count = (uint16_t)counts[s];
  }
  return true;
}

/* ------------------------------------------------------------ records */

/* Locates `name`; `end` is the offset of the terminating zero size. Rejects
 * malformed storage (overlong records, missing names, duplicates). */
static bool scan(const uint8_t *a, size_t size, const char *name, size_t *found, size_t *end) {
  if (!a || !name || size < 2) return false;
  *found = SIZE_MAX;
  size_t p = 0;
  while (p + 2 <= size) {
    size_t len = rd16(a + p);
    if (!len) { *end = p; return true; }
    if (len < 4 || len > size - p - 2) return false;
    const uint8_t *zero = memchr(a + p + 2, 0, len - 2);
    if (!zero) return false;
    if (!strcmp((const char *)a + p + 2, name)) {
      if (*found != SIZE_MAX) return false;
      *found = p;
    }
    p += len;
  }
  return false;
}

const uint8_t *storage_read(const uint8_t *a, size_t size, const char *name, size_t *len) {
  size_t found, end;
  if (!scan(a, size, name, &found, &end) || found == SIZE_MAX) return NULL;
  size_t head = 2 + strlen(name) + 1, total = rd16(a + found);
  if (total < head) return NULL;
  *len = total - head;
  return a + found + head;
}

static void flip(uint8_t *a, uint8_t *b) {
  while (a < --b) {
    uint8_t t = *a;
    *a++ = *b, *b = t;
  }
}

bool storage_put(uint8_t *a, size_t size, const char *name, const uint8_t *data, size_t len, size_t granule) {
  size_t found, end, nlen = name ? strlen(name) : 0;
  if (!data || !nlen || nlen > 32 || !scan(a, size, name, &found, &end)) return false;
  size_t head = 2 + nlen + 1, need = head + len;
  if (granule < 1) granule = 1;
  size_t rounded = (need + granule - 1) / granule * granule;
  if (need > 0xffff) return false;
  if (rounded > 0xffff) rounded = need;
  size_t at, total;
  if (found != SIZE_MAX) {
    size_t old = rd16(a + found);
    bool last = found + old == end;
    if (!last && need > old) { /* (it grows, with others after it: it goes to the end, they slide down) */
      if (end - old + need + 2 > size || !platform_storage_unpin()) return false;
      flip(a + found, a + found + old), flip(a + found + old, a + end), flip(a + found, a + end);
      found = end - old, last = true;
    }
    if (need <= old && !(last && rounded < old)) {
      total = old;                                  /* same size, padded */
    } else if (last) {
      total = rounded;                              /* only the end marker moves */
      if (found + total + 2 > size) {
        total = need;
        if (found + total + 2 > size) return false;
      }
    } else {
      return false;
    }
    at = found;
    if (total != old) wr16(a + found + total, 0);
  } else {
    total = rounded;
    if (end + total + 2 > size) total = need;
    if (end + total + 2 > size) return false;
    at = end;
    wr16(a + at + total, 0);
  }
  wr16(a + at, (unsigned)total);
  memcpy(a + at + 2, name, nlen + 1);
  memcpy(a + at + head, data, len);
  memset(a + at + head + len, 0, total - head - len);
  return true;
}

bool storage_remove_last(uint8_t *a, size_t size, const char *name) {
  size_t found, end;
  if (!scan(a, size, name, &found, &end) || found == SIZE_MAX) return false;
  if (found + rd16(a + found) != end) return false;
  wr16(a + found, 0);
  return true;
}

/* ------------------------------------------------------------ platform glue
 * On the calculator and the other targets each file is a save of NumPlay's, a line of numplay_saves.py
 * (platform_save_*, games/common/np_saves.h); on a computer (ND_RECORDS: the simulator, the tests) a record of
 * platform_storage's. */

#if ND_RECORDS
static int32_t file_read(const char *name, uint8_t *out, uint32_t cap) {
  size_t size, len;
  const uint8_t *a = platform_storage(&size), *d;
  if (!a || !(d = storage_read(a, size, name, &len))) return -1;
  if (cap) memcpy(out, d, len < cap ? len : cap);
  return (int32_t)len;
}
static bool file_write(const char *name, const uint8_t *data, size_t len, size_t granule) {
  size_t size;
  uint8_t *a = platform_storage(&size);
  if (!a || !storage_put(a, size, name, data, len, granule)) return false;
  platform_storage_commit();
  return true;
}
static void file_drop(const char *name) { /* (if nothing follows it: nothing moves) */
  size_t size;
  uint8_t *a = platform_storage(&size);
  if (a) storage_remove_last(a, size, name);
}
#else
#define file_read(name, out, cap) platform_save_read(name, out, cap)
#define file_write(name, data, len, granule) platform_save_write(name, data, (uint32_t)(len))
#define file_drop(name) platform_save_remove(name)
#endif

static const char *slot_name(int slot) {
  static const char *names[CUSTOM_SLOTS] = {"numdash1.ndl", "numdash2.ndl", "numdash3.ndl", "numdash4.ndl", "numdash5.ndl", "numdash6.ndl", "numdash7.ndl", "numdash8.ndl", "numdash9.ndl", "numdash10.ndl", "numdash11.ndl", "numdash12.ndl", "numdash13.ndl", "numdash14.ndl", "numdash15.ndl", "numdash16.ndl", "numdash17.ndl", "numdash18.ndl", "numdash19.ndl", "numdash20.ndl", "numdash21.ndl", "numdash22.ndl", "numdash23.ndl", "numdash24.ndl", "numdash25.ndl", "numdash26.ndl"};
  return names[slot];
}

bool save_write_progress(const Progress *p) {
  uint8_t buf[PROGRESS_BYTES];
  progress_encode(p, buf);
  if (!file_write("numdash.nds", buf, sizeof(buf), 1)) return false;
  uint8_t custom_extra[CUSTOM_EXTRA_BYTES];
  custom_extra_encode(p, custom_extra);
  if (!file_write("numdash.ndc", custom_extra, sizeof(custom_extra), 1)) return false;
#if ND_EXTRA_LEVELS
  uint8_t ext[EXTRA_BYTES];
  extra_encode(p, ext);
  return file_write("numdash.ndx", ext, sizeof(ext), 1);
#else
  return true;
#endif
}

bool save_write_custom(int slot, const LObj *objs, unsigned count, const CustomMeta *m) {
  size_t n = custom_encode(objs, count, m, level_scratch, sizeof(level_scratch));
  return n && file_write(slot_name(slot), level_scratch, n, 512);
}

bool save_read_custom(int slot, LObj *objs, unsigned cap, CustomMeta *m) {
  /* (a record from before could be longer, padded) */
  int32_t n = file_read(slot_name(slot), level_scratch, sizeof(level_scratch));
  return n >= 0 && custom_decode(level_scratch, (size_t)n < sizeof(level_scratch) ? (size_t)n : sizeof(level_scratch),
                                 objs, cap, m);
}

bool save_load_all(Progress *p, CustomMeta metas[CUSTOM_SLOTS]) {
  progress_defaults(p);
  memset(metas, 0, sizeof(CustomMeta) * CUSTOM_SLOTS);
  uint8_t d[CUSTOM_EXTRA_BYTES > PROGRESS_BYTES ? CUSTOM_EXTRA_BYTES : PROGRESS_BYTES];
  int32_t len = file_read("numdash.nds", d, PROGRESS_BYTES);
  if (len >= 0) {
    bool ok = progress_decode(p, d, (size_t)len < sizeof(d) ? (size_t)len : sizeof(d));
#if ND_EXTRA_LEVELS
    _Static_assert(EXTRA_BYTES <= PROGRESS_BYTES, "numdash.ndx read where numdash.nds was");
    if (ok && (len = file_read("numdash.ndx", d, EXTRA_BYTES)) >= 0)
      extra_decode(p, d, (size_t)len < EXTRA_BYTES ? (size_t)len : EXTRA_BYTES);
#endif
    if (ok && (len = file_read("numdash.ndc", d, CUSTOM_EXTRA_BYTES)) >= 0)
      custom_extra_decode(p, d, (size_t)len < CUSTOM_EXTRA_BYTES ? (size_t)len : CUSTOM_EXTRA_BYTES);
    for (int s = 0; s < CUSTOM_SLOTS; s++) {
      CustomMeta m;
      if (save_read_custom(s, level_objs, CUSTOM_MAX, &m)) metas[s] = m;
    }
    return ok;
  }
  len = file_read("numdash.ndd", NULL, 0);
  if (len < 0) {
    /* USB may install custom levels before the game has created numdash.nds.
       Still load their files and NDC progress on this first-run path. */
    if ((len = file_read("numdash.ndc", d, CUSTOM_EXTRA_BYTES)) >= 0)
      custom_extra_decode(p, d, (size_t)len < CUSTOM_EXTRA_BYTES ? (size_t)len : CUSTOM_EXTRA_BYTES);
    for (int slot = 0; slot < CUSTOM_SLOTS; slot++) {
      CustomMeta m;
      if (save_read_custom(slot, level_objs, CUSTOM_MAX, &m)) metas[slot] = m;
    }
    return true;
  }
  unsigned counts[CUSTOM_SLOTS], cap;
  LObj *objs = level_big_scratch(&cap);
  /* The old save goes to the end of the objects' room: they fill it from its start, slower than it is read. */
  size_t room = cap * sizeof(LObj);
  uint8_t *old = (uint8_t *)objs + room - (size_t)len;
  if ((size_t)len + 16 > room || file_read("numdash.ndd", old, (uint32_t)len) != len ||
      !legacy_decode(old, (size_t)len, p, objs, cap, counts, metas)) {
    progress_defaults(p);
    return false;
  }
  /* Everything is decoded: the old save goes. */
  file_drop("numdash.ndd");
  unsigned first = 0;
  for (int s = 0; s < CUSTOM_SLOTS; s++) {
    if (counts[s]) {
      CustomMeta m = metas[s];
      unsigned last_x = objs[first + counts[s] - 1].x;
      if (m.end_x < last_x + 300) m.end_x = (uint16_t)(last_x + 300 > 0xfff0 ? 0xfff0 : last_x + 300);
      m.theme %= 6;
      metas[s] = m;
      if (counts[s] > CUSTOM_MAX || !save_write_custom(s, objs + first, counts[s], &m)) metas[s].exists = false;
    } else {
      metas[s].exists = false;
    }
    first += counts[s];
  }
  return save_write_progress(p);
}
