<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { ArrowRight, Hide, Lock, View } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import appApi from "../../../api/app";
import { useTokenStore } from "../../../store/token";
import { useRememberPasswordStore } from "../../../store/remember_password";

const router = useRouter();
const tokenStore = useTokenStore();
const rememberStore = useRememberPasswordStore();
const token = ref("");
const remember = ref(rememberStore.getRememberPassword() === "true");
const visible = ref(false);
const loading = ref(false);
const error = ref("");

async function login() {
  if (loading.value) return;
  error.value = "";
  if (!token.value.trim()) {
    error.value = "请输入访问令牌";
    return;
  }
  loading.value = true;
  rememberStore.setRememberPassword(String(remember.value));
  tokenStore.setToken(token.value.trim());
  try {
    const { data } = await appApi.version();
    if (data.code !== 200) throw new Error(data.message || "访问令牌无效");
    await router.push("/traffic");
  } catch {
    tokenStore.clearToken();
    error.value = "登录失败，请检查访问令牌及服务连接";
    ElMessage.error(error.value);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <form class="login-form" @submit.prevent="login">
    <label class="token-label" for="access-token"
      >访问令牌 <span>Token</span></label
    >
    <div class="token-field" :class="{ 'has-error': error }">
      <Lock class="lock-icon" aria-hidden="true" />
      <input
        id="access-token"
        v-model="token"
        :type="visible ? 'text' : 'password'"
        placeholder="请输入你的访问令牌"
        autocomplete="current-password"
        :aria-invalid="!!error"
        :aria-describedby="error ? 'login-error' : 'token-help'"
        @input="error = ''"
      />
      <button
        class="visibility-button"
        type="button"
        :aria-label="visible ? '隐藏令牌' : '显示令牌'"
        :aria-pressed="visible"
        @click="visible = !visible"
      >
        <Hide v-if="visible" /><View v-else />
      </button>
    </div>
    <p v-if="error" id="login-error" class="form-error" role="alert">
      {{ error }}
    </p>
    <div class="login-options">
      <label class="remember-option"
        ><input v-model="remember" type="checkbox" />记住令牌</label
      >
    </div>
    <el-button
      class="login-submit"
      type="primary"
      native-type="submit"
      :loading="loading"
    >
      <span>{{ loading ? "正在连接" : "进入监控面板" }}</span><ArrowRight
        v-if="!loading"
      />
    </el-button>
    <p id="token-help" class="token-help">
      <Lock />使用服务端配置中的访问令牌登录
    </p>
  </form>
</template>

<style scoped lang="scss">
.token-label {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
  font-size: 13px;
  font-weight: 500;
  color: #365a4e;
}
.token-label span {
  color: #94a69b;
  font-size: 11px;
  font-weight: 400;
}
.token-field {
  display: flex;
  align-items: center;
  gap: 11px;
  height: 49px;
  padding: 0 13px;
  background: #f8fbf8;
  border: 1px solid #dce7de;
  border-radius: 9px;
  transition:
    border-color 0.2s,
    box-shadow 0.2s;
  &:focus-within {
    border-color: #59ac94;
    box-shadow: 0 0 0 3px #238e7d0c;
  }
  &.has-error {
    border-color: #d88576;
  }
  .lock-icon {
    width: 17px;
    height: 17px;
    color: #8aa493;
    flex-shrink: 0;
  }
  input {
    width: 100%;
    min-width: 0;
    border: 0;
    background: transparent;
    color: #2e5146;
    outline: none;
    font-size: 13px;
  }
  input::placeholder {
    color: #a3b1a8;
  }
}
.visibility-button {
  padding: 4px;
  margin-right: -4px;
  border: 0;
  background: transparent;
  color: #8aa493;
  display: grid;
  place-items: center;
  border-radius: 4px;
  svg {
    width: 17px;
    height: 17px;
  }
  &:hover {
    color: #238e7d;
  }
}
.form-error {
  margin: 8px 0 0;
  color: #b85e4d;
  font-size: 12px;
}
.login-options {
  display: flex;
  align-items: center;
  margin: 18px 0 25px;
}
.remember-option {
  display: flex;
  align-items: center;
  gap: 7px;
  color: #6a8070;
  font-size: 12px;
  cursor: pointer;
  input {
    width: 14px;
    height: 14px;
    margin: 0;
    accent-color: #238e7d;
  }
}
.login-submit.el-button {
  width: 100%;
  height: 47px;
  border-radius: 9px;
  font-size: 13px;
  letter-spacing: 1px;
  box-shadow: 0 5px 12px #238e7d19;
  svg {
    width: 17px;
    height: 17px;
    margin-left: 12px;
  }
}
.token-help {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  margin: 22px 0 0;
  color: #6f8376;
  font-size: 11px;
  svg {
    width: 12px;
    height: 12px;
  }
}
</style>
