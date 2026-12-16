<script setup lang="ts">
import { computed } from "vue";
import { Check, Monitor, Moon, Sunny } from "@element-plus/icons-vue";
import { useThemeStore, type ThemePreference } from "../store/theme";

const theme = useThemeStore();
const options = [
  { value: "system", label: "跟随系统", icon: Monitor },
  { value: "light", label: "浅色", icon: Sunny },
  { value: "dark", label: "深色", icon: Moon },
] as const;
const icon = computed(() =>
  theme.preference === "system"
    ? Monitor
    : theme.preference === "dark"
      ? Moon
      : Sunny,
);

function changeTheme(value: ThemePreference) {
  theme.setPreference(value);
}
</script>

<template>
  <el-select
    class="theme-switcher"
    aria-label="主题"
    :model-value="theme.preference"
    popper-class="theme-select-dropdown"
    placement="bottom-end"
    :show-arrow="false"
    :offset="8"
    @change="changeTheme"
  >
    <template #prefix>
      <component :is="icon" class="theme-icon" aria-hidden="true" />
    </template>
    <el-option
      v-for="option in options"
      :key="option.value"
      :label="option.label"
      :value="option.value"
    >
      <component :is="option.icon" aria-hidden="true" />
      <span>{{ option.label }}</span>
      <Check
        v-if="theme.preference === option.value"
        class="theme-option-check"
        aria-hidden="true"
      />
    </el-option>
  </el-select>
</template>

<style scoped lang="scss">
.theme-switcher.el-select {
  width: 120px;
  flex-shrink: 0;
  --el-select-border-color-hover: var(--app-accent-border);

  .theme-icon {
    width: 15px;
    height: 15px;
  }
  :deep(.el-select__wrapper) {
    min-height: 34px;
    padding: 0 10px;
    gap: 7px;
    border-radius: 9px;
    background: var(--app-surface);
    font-size: 12px;
  }
  :deep(.el-select__prefix),
  :deep(.el-select__placeholder),
  :deep(.el-select__caret) {
    color: var(--app-text-muted);
  }
  :deep(.el-select__caret) {
    font-size: 11px;
  }
  :deep(.el-select__wrapper.is-focused) {
    box-shadow:
      0 0 0 1px var(--el-color-primary) inset,
      0 0 0 3px var(--login-input-focus);
  }
}
</style>

<style lang="scss">
// The select menu is teleported to the document body.
.theme-select-dropdown.el-popper {
  min-width: 152px;
  padding: 6px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-surface);
  box-shadow: var(--el-box-shadow-light);

  .el-select-dropdown__list {
    padding: 0;
  }
  .el-select-dropdown__item {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 36px;
    padding: 0 10px;
    border-radius: 7px;
    color: var(--app-text);
    font-size: 12px;

    &.is-hovering {
      background: var(--app-surface-subtle);
    }
    &.is-selected {
      background: var(--app-accent-soft);
      color: var(--app-accent-text);
      font-weight: 500;
    }
    svg {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
    }
    .theme-option-check {
      margin-left: auto;
    }
  }
}
</style>
