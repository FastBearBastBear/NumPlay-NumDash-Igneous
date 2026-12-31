#ifndef NUMDASH_PLATFORM_H
#define NUMDASH_PLATFORM_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

enum { K_LEFT = 1, K_RIGHT = 2, K_UP = 4, K_DOWN = 8, K_OK = 16, K_EXE = 32,
       K_BACK = 64, K_HOME = 128, K_TOOL = 256, K_SHIFT = 512, K_ERASE = 1024,
       K_SAVE = 2048, K_UNDO = 4096, K_CHECK = 8192, K_PLUS = 16384, K_MINUS = 32768,
       K_COPY = 65536, K_PROPS = 131072, K_REDO = 262144, K_CHECKPOINT_DELETE = 524288,
       K_PAGE1 = 1048576, K_PAGE2 = 2097152, K_PAGE3 = 4194304, K_PAGE4 = 8388608,
       K_PAGE5 = 16777216, K_PAGE6 = 33554432, K_PAGE7 = 67108864, K_PAGE8 = 134217728,
       K_PAGE9 = 268435456, K_HITBOXES = 536870912, K_NOCLIP = 1073741824 };
/* Port editor rotation keys; bit 31 is reserved for clockwise rotation. */
#define K_ROTATE_CW UINT32_C(0x80000000)
#define K_ROTATE_CCW (K_SAVE | K_UNDO)

bool platform_init(void);
void platform_close(void);
/* On the calculator: hold Home back while the app runs, and clear its RAM
 * when it ends (games/common/epsilon_app.h). */
bool platform_begin(void);
int platform_end(void);
/* Keys held now, plus keys pressed and released since the previous call. */
uint32_t platform_keys(void);
/* Logical 320x240 mouse coordinates; bit 0 = left held, bit 1 = right held. */
uint32_t platform_pointer(int *x, int *y);
uint32_t platform_millis(void);
void platform_sleep(unsigned ms);
uint32_t platform_random(void);

/* A frame is sent as horizontal strips (top to bottom) between begin/end.
 * vsync asks the device to start on the LCD's vertical blank. */
void platform_frame_begin(bool vsync);
void platform_strip(int y, int h, const uint16_t *pixels);
void platform_frame_end(void);

/* A save of NumPlay's, a line of numplay_saves.py (games/common/np_saves.h): its size (only its first cap bytes read
 * into out), -1 if none; written (false: no room, what was there stays); gone. Not on a computer (ND_RECORDS). */
int32_t platform_save_read(const char *name, uint8_t *out, uint32_t cap);
bool platform_save_write(const char *name, const uint8_t *data, uint32_t len);
bool platform_save_remove(const char *name);

/* Browser Run Port callbacks; no-op on calculator and native desktop builds. */
unsigned platform_runport_best(const char *level_id);
void platform_runport_attempt(const char *level_id);
void platform_runport_result(const char *level_id, unsigned percent, unsigned coins);

/* Epsilon's record file system (magic words excluded), or NULL. On a computer (ND_RECORDS) writes go
 * through save.c's move-safe helpers; commit persists them where needed. */
uint8_t *platform_storage(size_t *size);
void platform_storage_commit(void);
/* before records move: the calculator's memory of the last one looked up is cleared; false if it can't be (then
   nothing may move) */
bool platform_storage_unpin(void);
#endif
