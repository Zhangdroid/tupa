#pragma once
#include <stdint.h>

int32_t tupa_migrate(int32_t version, int32_t marker, int32_t empty);
int32_t tupa_legacy(int32_t copies, int32_t archived, int32_t matches);
int32_t tupa_storage(int32_t request, int32_t state, int32_t current, int32_t approved);
int32_t tupa_revision(int32_t kind, int32_t selected);
int32_t tupa_answer(int32_t current, int32_t status);
int64_t tupa_room(int64_t quota, int64_t used, int64_t free);
int32_t tupa_cost(int32_t aws, int64_t free, int64_t room, int64_t files, int64_t file_limit, int64_t records, int64_t record_limit);
int64_t tupa_step(int64_t most);
int32_t tupa_participant(int32_t linked, int32_t joined, int32_t first_claimed);
int64_t tupa_share(int64_t total, int64_t fixed, int32_t count, int32_t rank);
int64_t tupa_amount(int64_t state, int64_t low, int64_t high, int32_t count, int32_t scale, int32_t share);
int64_t tupa_portion(int64_t total, int64_t weight, int64_t sum, int32_t remainder);
int32_t tupa_uneven(int64_t least, int64_t most);
int64_t tupa_span(int32_t start, int32_t end, int32_t today);
int32_t tupa_next(int32_t anytime, int32_t stay, int32_t start, int32_t end);
int32_t tupa_gap(int32_t seconds, int32_t flight, int32_t stay);
int32_t tupa_allowance(int32_t transit, int32_t stay, int32_t hasEnd);
int32_t tupa_evening(int32_t end, int32_t now);
int32_t tupa_walk(int32_t centimeters);
int32_t tupa_greeting(int32_t hour);
int32_t tupa_preview(int32_t days, int32_t flight, int32_t weather, int32_t offset, int32_t stay);
int32_t tupa_plan(int32_t flags, int64_t cursor, int64_t remote);
int64_t tupa_tick(int64_t last, int32_t counter, int64_t now);
int32_t tupa_fits(int32_t count, int32_t bytes);
int32_t tupa_confirm(int32_t mask, int32_t slot, int32_t queued, int32_t record, int32_t fields, int32_t deletion);
int32_t tupa_conflict(int32_t guarded, int32_t expected, int32_t replay);
int32_t tupa_recovery(int32_t action, int32_t writable, int32_t same, int32_t busy);
int32_t tupa_settle(int32_t sent, int32_t confirmed, int32_t referenced);
int64_t tupa_success(int32_t synced, int32_t pending, int64_t now);
int32_t tupa_admit(int32_t held, int32_t member);
int32_t tupa_failure(int32_t status);
int32_t tupa_checkpoint(int64_t watermark, int64_t next, int32_t saved, int32_t received, int32_t same);
int32_t tupa_entry(int64_t previous, int64_t seq, int64_t watermark, int32_t clocks_valid, int32_t selected, int32_t added);
int32_t tupa_page(int64_t last, int64_t cursor, int64_t watermark, int32_t count, int32_t limit, int32_t more);
int32_t tupa_writable(int32_t viewer, int32_t selected, int32_t home, int32_t explicit_write);
int32_t tupa_date(int32_t year, int32_t month, int32_t day, int32_t months);
