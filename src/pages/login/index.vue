<script setup lang="ts">
import { TrendCharts } from "@element-plus/icons-vue";
import LoginForm from "./components/LoginForm.vue";
import ThemeSwitcher from "../../components/ThemeSwitcher.vue";
</script>

<template>
  <main class="login-page">
    <header class="login-header">
      <a class="login-brand" href="#/login" aria-label="流量监控首页">
        <span class="brand-symbol"><TrendCharts /></span>
        <span>流量监控</span>
      </a>
      <ThemeSwitcher />
    </header>

    <section class="login-card" aria-labelledby="login-title">
      <div class="login-heading">
        <span class="welcome-line"></span>
        <h1 id="login-title">欢迎回来</h1>
        <p>登录，查看你的网络流量。</p>
      </div>
      <LoginForm />
    </section>
  </main>
</template>

<style scoped lang="scss">
@use "./index.scss";
</style>
