#pragma once
#include <stdint.h>

int32_t tupa_plan(int32_t flags, int64_t cursor, int64_t remote);
int64_t tupa_tick(int64_t last, int32_t counter, int64_t now);
int32_t tupa_fits(int32_t count, int32_t bytes);
int32_t tupa_settle(int32_t sent, int32_t confirmed, int32_t referenced);
int64_t tupa_success(int32_t synced, int32_t pending, int64_t now);
int32_t tupa_admit(int32_t held, int32_t member);
int32_t tupa_failure(int32_t status);
