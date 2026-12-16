<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  Calendar,
  Connection,
  Download,
  EditPen,
  Monitor,
  Position,
  Refresh,
  SwitchButton,
  TrendCharts,
  Upload,
} from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { Chart } from "chart.js/auto";
import appApi, {
  AppState,
  cycleStatisticMethodEnum,
  CycleType,
} from "../api/app";
import trafficApi, {
  MonitorDay,
  MonitorHour,
  MonitorSecond,
} from "../api/traffic";
import { formatBytes, formatDate, formatDateTime } from "../util/str_util";
import { useTokenStore } from "../store/token";
import { useThemeStore } from "../store/theme";
import ThemeSwitcher from "../components/ThemeSwitcher.vue";

const router = useRouter();
const theme = useThemeStore();
const appState = ref<AppState | null>(null);
const version = ref("");
const loading = ref(false);
const failedSections = ref<string[]>([]);
const lastUpdated = ref("");
const dayRecords = ref<MonitorDay[]>([]);
const hourRecords = ref<MonitorHour[]>([]);
const secondRecords = ref<MonitorSecond[]>([]);
const dayChart = ref<HTMLCanvasElement | null>(null);
const hourChart = ref<HTMLCanvasElement | null>(null);
const secondChart = ref<HTMLCanvasElement | null>(null);
const chartErrors = ref({ day: false, hour: false, second: false });
let charts: Chart<"bar" | "line">[] = [];
let disposed = false;

const cycle = computed(() => appState.value?.cycle);
const hasLimit = computed(() => !!cycle.value && cycle.value.traffic_limit > 0);
const usedPercent = computed(() =>
  hasLimit.value
    ? Math.max(
        0,
        (cycle.value!.traffic_usage / cycle.value!.traffic_limit) * 100,
      )
    : 0,
);
const remaining = computed(() =>
  cycle.value
    ? Math.max(0, cycle.value.traffic_limit - cycle.value.traffic_usage)
    : undefined,
);
const exceeded = computed(() => hasLimit.value && usedPercent.value > 100);
const cycleLabel = computed(() => {
  if (!cycle.value) return "未配置周期";
  try {
    const type = new CycleType(cycle.value.cycle_type);
    if (type.type === CycleType.DAY) return "每 " + type.interval + " 天";
    if (type.type === CycleType.MONTH) return "每 " + type.interval + " 个月";
    if (type.type === CycleType.ONCE) return "固定周期";
  } catch {
    /* Display the cycle dates when the server uses an unknown cycle type. */
  }
  return "自定义周期";
});
const statisticMethod = computed(() => {
  const method = cycle.value
    ?.statistic_method as keyof typeof cycleStatisticMethodEnum;
  return cycleStatisticMethodEnum[method] || method || "—";
});
const cycleDays = computed(() => {
  if (!cycle.value) return null;
  const start = Date.parse(cycle.value.current_cycle_start_date.slice(0, 10));
  const end = Date.parse(cycle.value.current_cycle_end_date.slice(0, 10));
  const today = Date.parse(formatDate(new Date()));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return null;
  const total = Math.round((end - start) / 86400000) + 1;
  const elapsed = Math.max(
    0,
    Math.min(total, Math.floor((today - start) / 86400000)),
  );
  return {
    total,
    elapsed,
    remaining: total - elapsed,
    percent: (elapsed / total) * 100,
  };
});
const currentDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "long",
  day: "numeric",
}).format(new Date());

function displayBytes(value: number | undefined) {
  return value === undefined ? "—" : formatBytes(value);
}

function createChart(
  canvas: HTMLCanvasElement | null,
  type: "bar" | "line",
  labels: string[],
  uplink: number[],
  downlink: number[],
) {
  if (!canvas) return;
  const line = type === "line";
  const styles = getComputedStyle(document.documentElement);
  const color = (name: string) => styles.getPropertyValue(name).trim();
  charts.push(
    new Chart<"bar" | "line">(canvas, {
      type,
      data: {
        labels,
        datasets: [
          {
            label: "上行",
            data: uplink,
            backgroundColor: color(
              line ? "--chart-uplink-fill" : "--chart-uplink",
            ),
            borderColor: color("--chart-uplink-line"),
            borderWidth: line ? 2 : 0,
            borderRadius: 3,
            borderSkipped: false,
            fill: line,
            tension: 0.35,
            pointRadius: 0,
            pointHitRadius: 12,
            maxBarThickness: 14,
          },
          {
            label: "下行",
            data: downlink,
            backgroundColor: color(
              line ? "--chart-downlink-fill" : "--chart-downlink",
            ),
            borderColor: color("--chart-downlink-line"),
            borderWidth: line ? 2 : 0,
            borderRadius: 3,
            borderSkipped: false,
            fill: line,
            tension: 0.35,
            pointRadius: 0,
            pointHitRadius: 12,
            maxBarThickness: 14,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: {
          duration: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? 0
            : 400,
        },
        interaction: { mode: "index", intersect: false },
        layout: { padding: { top: 12, right: 5 } },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: {
              color: color("--app-text-muted"),
              font: { size: 11 },
              maxTicksLimit: line ? 5 : 8,
              maxRotation: 0,
              callback: (value) => {
                const label = labels[Number(value)] || "";
                return line ? label.slice(0, 5) : label;
              },
            },
          },
          y: {
            beginAtZero: true,
            grid: { color: color("--chart-grid"), tickLength: 0 },
            border: { display: false, dash: [4, 4] },
            ticks: {
              color: color("--app-text-muted"),
              font: { size: 11 },
              padding: 10,
              maxTicksLimit: 5,
              callback: (value) => formatBytes(Number(value), 1),
            },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: color("--chart-tooltip-bg"),
            titleColor: color("--chart-tooltip-text"),
            bodyColor: color("--chart-tooltip-text"),
            padding: 12,
            cornerRadius: 9,
            callbacks: {
              label: (context) =>
                context.dataset.label + "  " + formatBytes(context.parsed.y),
            },
          },
        },
      },
    }),
  );
}

function redrawCharts() {
  charts.forEach((chart) => chart.destroy());
  charts = [];
  createChart(
    dayChart.value,
    "bar",
    dayRecords.value.map((item) => item.day.slice(5).replace("-", "/")),
    dayRecords.value.map((item) => item.uplink_traffic_usage),
    dayRecords.value.map((item) => item.downlink_traffic_usage),
  );
  createChart(
    hourChart.value,
    "bar",
    hourRecords.value.map((item) => String(item.hour).padStart(2, "0") + ":00"),
    hourRecords.value.map((item) => item.uplink_traffic_usage),
    hourRecords.value.map((item) => item.downlink_traffic_usage),
  );
  createChart(
    secondChart.value,
    "line",
    secondRecords.value.map((item) => item.end_time.slice(11, 19)),
    secondRecords.value.map((item) => item.uplink_traffic_usage),
    secondRecords.value.map((item) => item.downlink_traffic_usage),
  );
}

async function refreshData() {
  if (loading.value) return;
  loading.value = true;
  const now = new Date();
  const startDay = new Date(now);
  startDay.setDate(now.getDate() - 29);
  const requests = [
    appApi.get_app_state(),
    appApi.version(),
    trafficApi.list_traffic_day({
      start_date: formatDate(startDay),
      end_date: formatDate(now),
    }),
    trafficApi.list_traffic_hour({
      start_time: formatDateTime(new Date(now.getTime() - 86400000)),
      end_time: formatDateTime(now),
    }),
    trafficApi.list_traffic_second({
      start_time: formatDateTime(new Date(now.getTime() - 600000)),
      end_time: formatDateTime(now),
    }),
  ] as const;
  const results = await Promise.allSettled(requests);
  if (disposed) return;
  const failures: string[] = [];
  const sectionNames = [
    "周期信息",
    "版本信息",
    "每日统计",
    "小时统计",
    "分钟统计",
  ];
  results.forEach((result, index) => {
    if (result.status === "rejected" || result.value.data.code !== 200)
      failures.push(sectionNames[index]);
  });
  failedSections.value = failures;
  const [stateResult, versionResult, dayResult, hourResult, secondResult] =
    results;
  if (stateResult.status === "fulfilled" && stateResult.value.data.code === 200)
    appState.value = stateResult.value.data.data;
  if (
    versionResult.status === "fulfilled" &&
    versionResult.value.data.code === 200
  )
    version.value = versionResult.value.data.data;
  chartErrors.value = {
    day: failures.includes("每日统计"),
    hour: failures.includes("小时统计"),
    second: failures.includes("分钟统计"),
  };
  if (dayResult.status === "fulfilled" && dayResult.value.data.code === 200)
    dayRecords.value = dayResult.value.data.data;
  if (hourResult.status === "fulfilled" && hourResult.value.data.code === 200)
    hourRecords.value = hourResult.value.data.data;
  if (
    secondResult.status === "fulfilled" &&
    secondResult.value.data.code === 200
  )
    secondRecords.value = secondResult.value.data.data;
  if (!failures.length)
    lastUpdated.value = now.toLocaleTimeString("zh-CN", { hour12: false });
  loading.value = false;
  await nextTick();
  if (!disposed) redrawCharts();
}

function logout() {
  useTokenStore().clearToken();
  router.push("/login");
}

const modifyDialogVisible = ref(false);
const modifying = ref(false);
const modifyForm = ref({ uplink_traffic_usage: 0, downlink_traffic_usage: 0 });
async function modifyData() {
  if (modifying.value) return;
  const { uplink_traffic_usage: uplink, downlink_traffic_usage: downlink } =
    modifyForm.value;
  if (!Number.isFinite(uplink) || !Number.isFinite(downlink)) {
    ElMessage.warning("请输入有效的流量数值");
    return;
  }
  modifying.value = true;
  try {
    const { data } = await trafficApi.modify_data({
      uplink_traffic_usage: Math.floor(uplink * 1024 ** 3),
      downlink_traffic_usage: Math.floor(downlink * 1024 ** 3),
    });
    if (data.code !== 200) throw new Error(data.message || "修正失败");
    modifyDialogVisible.value = false;
    modifyForm.value = { uplink_traffic_usage: 0, downlink_traffic_usage: 0 };
    ElMessage.success("流量数据已修正");
    await refreshData();
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "修正失败，请稍后重试",
    );
  } finally {
    modifying.value = false;
  }
}

const sendingStatistics = ref(false);
async function sendTodayStatistics() {
  if (sendingStatistics.value) return;
  sendingStatistics.value = true;
  try {
    const { data } = await trafficApi.send_today_statistics();
    if (data.code !== 200) throw new Error(data.message || "发送失败");
    ElMessage.success("今日统计已发送");
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : "发送失败，请稍后重试",
    );
  } finally {
    sendingStatistics.value = false;
  }
}

watch(() => theme.isDark, redrawCharts, { flush: "post" });
onMounted(refreshData);
onBeforeUnmount(() => {
  disposed = true;
  charts.forEach((chart) => chart.destroy());
});
</script>

<template>
  <div class="dashboard">
    <header class="app-header">
      <div class="header-inner">
        <router-link to="/traffic" class="app-brand"
          ><span class="brand-mark"><TrendCharts /></span
          ><span>流量监控</span></router-link
        >
        <span class="current-page"><Monitor />流量概览</span>
        <div class="header-account">
          <ThemeSwitcher />
          <span
            class="connection-state"
            :class="{
              connected: appState && !failedSections.includes('周期信息'),
            }"
            ><i></i
            >{{
              loading
                ? "连接中"
                : appState && !failedSections.includes("周期信息")
                  ? "已连接"
                  : "连接异常"
            }}</span
          >
          <button
            class="logout-button"
            type="button"
            aria-label="退出登录"
            @click="logout"
          >
            <SwitchButton /><span>退出登录</span>
          </button>
        </div>
      </div>
    </header>

    <main class="dashboard-main" :aria-busy="loading">
      <div class="page-heading">
        <div>
          <h1>流量概览</h1>
          <p>查看当前周期用量与网络流量趋势</p>
        </div>
        <div class="heading-actions">
          <span class="today"><Calendar />{{ currentDate }}</span
          ><el-button :icon="Refresh" :loading="loading" @click="refreshData"
            >刷新数据</el-button
          >
        </div>
      </div>

      <div v-if="failedSections.length" class="error-banner" role="alert">
        <span
          >{{ failedSections.join("、") }}加载失败，请重试或检查服务连接。</span
        >
        <button type="button" :disabled="loading" @click="refreshData">
          重新加载
        </button>
      </div>

      <section class="summary-grid" aria-label="当前周期流量">
        <article class="usage-card" :class="{ exceeded }">
          <div class="usage-copy">
            <p class="metric-label">
              <span class="small-dot"></span>本周期已用流量
            </p>
            <strong class="usage-number">{{
              displayBytes(cycle?.traffic_usage)
            }}</strong>
            <p class="usage-limit">
              总额度 <span>{{ displayBytes(cycle?.traffic_limit) }}</span>
            </p>
            <div class="remaining-tag">
              {{ exceeded ? "超出额度" : "剩余可用"
              }}<b>{{
                exceeded && cycle
                  ? displayBytes(cycle.traffic_usage - cycle.traffic_limit)
                  : displayBytes(remaining)
              }}</b>
            </div>
          </div>
          <div
            class="usage-ring"
            :style="{
              '--progress': Math.min(100, usedPercent) + '%',
              '--ring-color': exceeded
                ? 'var(--app-warning-strong)'
                : 'var(--app-progress-traffic)',
            }"
            role="img"
            :aria-label="
              hasLimit
                ? '流量已使用 ' + usedPercent.toFixed(1) + '%'
                : '暂无流量额度数据'
            "
          >
            <div>
              <strong
                >{{ hasLimit ? usedPercent.toFixed(1) : "—"
                }}<small v-if="hasLimit">%</small></strong
              ><span>已使用</span>
            </div>
          </div>
        </article>
        <article class="metric-card">
          <div class="metric-top">
            <span class="metric-icon uplink"><Upload /></span
            ><span class="period-label">当前周期</span>
          </div>
          <p class="metric-label">上行流量</p>
          <strong class="metric-number">{{
            displayBytes(cycle?.uplink_traffic_usage)
          }}</strong>
          <p class="metric-note">
            <span class="legend-dot green"></span>从服务器发送的数据
          </p>
        </article>
        <article class="metric-card">
          <div class="metric-top">
            <span class="metric-icon downlink"><Download /></span
            ><span class="period-label">当前周期</span>
          </div>
          <p class="metric-label">下行流量</p>
          <strong class="metric-number">{{
            displayBytes(cycle?.downlink_traffic_usage)
          }}</strong>
          <p class="metric-note">
            <span class="legend-dot blue"></span>服务器接收的数据
          </p>
        </article>
      </section>

      <div class="primary-grid">
        <section class="panel daily-panel" aria-labelledby="daily-title">
          <div class="panel-heading">
            <div>
              <h2 id="daily-title">每日流量</h2>
              <p>最近 30 天的流量变化</p>
            </div>
            <span class="range-label">最近 30 天</span>
          </div>
          <div class="chart-legend">
            <span><i class="legend-dot green"></i>上行</span
            ><span><i class="legend-dot blue"></i>下行</span>
          </div>
          <div class="chart-area daily-chart">
            <canvas
              ref="dayChart"
              role="img"
              aria-label="最近30天上行和下行流量柱状图"
            ></canvas>
            <div
              v-if="loading || chartErrors.day || !dayRecords.length"
              class="chart-placeholder"
            >
              {{
                loading
                  ? "正在加载流量数据…"
                  : chartErrors.day
                    ? "每日统计加载失败"
                    : "暂无每日流量数据"
              }}
            </div>
          </div>
        </section>

        <section class="panel cycle-panel" aria-labelledby="cycle-title">
          <div class="panel-heading">
            <h2 id="cycle-title">当前周期</h2>
            <span class="cycle-type">{{ cycleLabel }}</span>
          </div>
          <div v-if="cycle" class="cycle-content">
            <div class="cycle-dates">
              <Calendar aria-hidden="true" />
              <span>{{ cycle.current_cycle_start_date.slice(0, 10) }}</span>
              <span class="date-connector" aria-label="至">—</span>
              <span>{{ cycle.current_cycle_end_date.slice(0, 10) }}</span>
            </div>
            <div class="cycle-comparison" aria-label="周期与流量进度对比">
              <div v-if="cycleDays" class="comparison-row time-progress">
                <div class="progress-heading">
                  <span><i class="progress-dot"></i>周期进度</span>
                  <strong
                    >{{ cycleDays.percent.toFixed(1) }}<small>%</small></strong
                  >
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-label="周期进度"
                  :aria-valuenow="Number(cycleDays.percent.toFixed(1))"
                  :aria-valuemin="0"
                  :aria-valuemax="100"
                  :aria-valuetext="
                    '已过 ' +
                    cycleDays.elapsed +
                    ' 天，共 ' +
                    cycleDays.total +
                    ' 天'
                  "
                >
                  <span :style="{ width: cycleDays.percent + '%' }"></span>
                </div>
                <p class="progress-caption">
                  <span
                    >已过 {{ cycleDays.elapsed }} /
                    {{ cycleDays.total }} 天</span
                  >
                  <span>剩余 {{ cycleDays.remaining }} 天</span>
                </p>
              </div>
              <p v-else class="progress-unavailable">周期日期不可用</p>
              <div
                class="comparison-row traffic-progress"
                :class="{ 'is-exceeded': exceeded }"
              >
                <div class="progress-heading">
                  <span><i class="progress-dot"></i>流量使用</span>
                  <strong
                    >{{ hasLimit ? usedPercent.toFixed(1) : "—"
                    }}<small v-if="hasLimit">%</small></strong
                  >
                </div>
                <div
                  class="progress-track"
                  :role="hasLimit ? 'progressbar' : undefined"
                  aria-label="流量使用"
                  :aria-valuenow="
                    hasLimit
                      ? Math.min(100, Number(usedPercent.toFixed(1)))
                      : undefined
                  "
                  :aria-valuemin="hasLimit ? 0 : undefined"
                  :aria-valuemax="hasLimit ? 100 : undefined"
                  :aria-valuetext="
                    hasLimit
                      ? '已使用 ' +
                        usedPercent.toFixed(1) +
                        '%，' +
                        displayBytes(cycle.traffic_usage) +
                        ' / ' +
                        displayBytes(cycle.traffic_limit)
                      : undefined
                  "
                >
                  <span
                    :style="{ width: Math.min(100, usedPercent) + '%' }"
                  ></span>
                </div>
                <p class="progress-caption">
                  <span
                    >{{ displayBytes(cycle.traffic_usage) }} /
                    {{
                      hasLimit
                        ? displayBytes(cycle.traffic_limit)
                        : "未设置额度"
                    }}</span
                  >
                  <span v-if="exceeded"
                    >超出
                    {{
                      displayBytes(cycle.traffic_usage - cycle.traffic_limit)
                    }}</span
                  >
                </p>
              </div>
            </div>
            <dl class="cycle-details">
              <div>
                <dt>统计方式</dt>
                <dd>{{ statisticMethod }}</dd>
              </div>
              <div>
                <dt>达限执行</dt>
                <dd>
                  <code v-if="appState?.config.traffic_cycle?.exec">{{
                    appState.config.traffic_cycle.exec
                  }}</code><span v-else>未配置</span>
                </dd>
              </div>
            </dl>
          </div>
          <div v-else class="cycle-empty">
            {{
              loading
                ? "正在加载周期信息…"
                : failedSections.includes("周期信息")
                  ? "周期信息加载失败"
                  : "暂未配置流量周期"
            }}
          </div>
          <div class="cycle-actions">
            <el-button
              :icon="Position"
              :loading="sendingStatistics"
              :disabled="!cycle"
              @click="sendTodayStatistics"
              >发送今日统计</el-button
            ><el-button
              :icon="EditPen"
              :disabled="!cycle || loading"
              @click="modifyDialogVisible = true"
              >修正数据</el-button
            >
          </div>
        </section>
      </div>

      <div class="secondary-grid">
        <section class="panel" aria-labelledby="hour-title">
          <div class="panel-heading">
            <div>
              <h2 id="hour-title">小时流量</h2>
              <p>最近 24 小时</p>
            </div>
            <div class="chart-legend">
              <span><i class="legend-dot green"></i>上行</span
              ><span><i class="legend-dot blue"></i>下行</span>
            </div>
          </div>
          <div class="chart-area compact-chart">
            <canvas
              ref="hourChart"
              role="img"
              aria-label="最近24小时上行和下行流量柱状图"
            ></canvas>
            <div
              v-if="loading || chartErrors.hour || !hourRecords.length"
              class="chart-placeholder"
            >
              {{
                loading
                  ? "正在加载流量数据…"
                  : chartErrors.hour
                    ? "小时统计加载失败"
                    : "暂无小时流量数据"
              }}
            </div>
          </div>
        </section>
        <section class="panel" aria-labelledby="second-title">
          <div class="panel-heading">
            <div>
              <h2 id="second-title">分钟流量</h2>
              <p>最近 10 分钟</p>
            </div>
            <div class="chart-legend">
              <span><i class="legend-dot green"></i>上行</span
              ><span><i class="legend-dot blue"></i>下行</span>
            </div>
          </div>
          <div class="chart-area compact-chart">
            <canvas
              ref="secondChart"
              role="img"
              aria-label="最近10分钟上行和下行流量折线图"
            ></canvas>
            <div
              v-if="loading || chartErrors.second || !secondRecords.length"
              class="chart-placeholder"
            >
              {{
                loading
                  ? "正在加载流量数据…"
                  : chartErrors.second
                    ? "分钟统计加载失败"
                    : "暂无分钟流量数据"
              }}
            </div>
          </div>
        </section>
      </div>

      <footer class="dashboard-footer">
        <div class="server-details">
          <span
            ><Monitor />{{ appState?.config.vps_name || "服务器未连接" }}</span
          ><span><Connection />{{ appState?.config.network_name || "—" }}</span
          ><span v-if="version">版本 {{ version }}</span>
        </div>
        <span>{{
          lastUpdated
            ? "更新于 " + lastUpdated
            : loading
              ? "正在连接服务"
              : "等待数据更新"
        }}</span>
      </footer>
    </main>

    <el-dialog
      v-model="modifyDialogVisible"
      title="修正流量数据"
      width="min(480px, calc(100vw - 32px))"
      :close-on-click-modal="!modifying"
      :close-on-press-escape="!modifying"
      :show-close="!modifying"
    >
      <p class="modify-description">
        填写需要调整的流量差额。正数补记，负数扣减。
      </p>
      <el-form
        :model="modifyForm"
        label-position="top"
        @submit.prevent="modifyData"
      >
        <el-form-item label="上行流量（GB）"
          ><el-input-number
            v-model="modifyForm.uplink_traffic_usage"
            :precision="2"
            :controls="false"
            :disabled="modifying"
            aria-label="上行流量修正值"
        /></el-form-item>
        <el-form-item label="下行流量（GB）"
          ><el-input-number
            v-model="modifyForm.downlink_traffic_usage"
            :precision="2"
            :controls="false"
            :disabled="modifying"
            aria-label="下行流量修正值"
        /></el-form-item>
      </el-form>
      <p class="modify-example">
        例如，少统计 1.23 GB 填写 1.23，多统计 4.56 GB 填写 -4.56。
      </p>
      <template #footer
        ><el-button :disabled="modifying" @click="modifyDialogVisible = false"
          >取消</el-button
        ><el-button type="primary" :loading="modifying" @click="modifyData"
          >确认修正</el-button
        ></template
      >
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.dashboard {
  min-height: 100vh;
  background: var(--app-bg);
}
.app-header {
  height: 75px;
  background: var(--app-surface);
  border-bottom: 1px solid var(--app-border);
}
.header-inner {
  max-width: 1296px;
  height: 100%;
  padding: 0 36px;
  margin: auto;
  display: flex;
  align-items: center;
}
.app-brand {
  display: flex;
  align-items: center;
  gap: 11px;
  color: var(--app-text-heading);
  font-size: 18px;
  font-weight: 650;
  letter-spacing: 1px;
  text-decoration: none;
}
.brand-mark {
  display: grid;
  place-items: center;
  width: 35px;
  height: 35px;
  color: #fff;
  background: var(--el-color-primary);
  border-radius: 11px;
  svg {
    width: 22px;
    height: 22px;
  }
}
.current-page {
  display: flex;
  height: 100%;
  align-items: center;
  gap: 8px;
  margin-left: 65px;
  padding: 0 5px;
  color: var(--app-accent-text);
  font-size: 13px;
  border-bottom: 2px solid var(--app-progress-traffic);
  svg {
    width: 17px;
    height: 17px;
  }
}
.header-account {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 27px;
}
.connection-state {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--app-warning-text);
  font-size: 11px;
  i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #c8a582;
  }
  &.connected {
    color: var(--app-accent-muted);
    i {
      background: #66af87;
      box-shadow: 0 0 0 3px #66af8710;
    }
  }
}
.logout-button {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 0;
  background: transparent;
  border: 0;
  color: var(--app-text-muted);
  font-size: 12px;
  svg {
    width: 16px;
    height: 16px;
  }
  &:hover {
    color: var(--el-color-primary);
  }
}
.dashboard-main {
  max-width: 1296px;
  margin: auto;
  padding: 34px 36px 22px;
}
.page-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  margin-bottom: 27px;
  h1 {
    margin: 0 0 8px;
    color: var(--app-text-heading);
    font-size: 26px;
    line-height: 1.4;
    font-weight: 650;
    letter-spacing: 1px;
  }
  p {
    margin: 0;
    color: var(--app-text-muted);
    font-size: 12px;
  }
}
.heading-actions {
  display: flex;
  align-items: center;
  gap: 22px;
}
.today {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--app-text-muted);
  font-size: 12px;
  svg {
    width: 15px;
    height: 15px;
  }
}
.heading-actions .el-button {
  height: 35px;
  font-size: 12px;
  color: var(--app-text-muted);
  background: var(--app-surface);
  border-color: var(--app-border);
}
.error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 20px;
  padding: 12px 16px;
  background: var(--app-warning-bg);
  color: var(--app-warning-text);
  border: 1px solid var(--app-warning-border);
  border-radius: 10px;
  font-size: 12px;
  button {
    background: transparent;
    padding: 4px;
    border: 0;
    color: var(--app-warning-text);
    white-space: nowrap;
    text-decoration: underline;
  }
}
.summary-grid {
  display: grid;
  grid-template-columns: 1.7fr 1fr 1fr;
  gap: 20px;
  margin-bottom: 23px;
}
.usage-card,
.metric-card {
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 16px;
}
.usage-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20px;
  padding: 24px 28px;
  background:
    radial-gradient(ellipse at 100% 0%, var(--app-usage-glow) 0%, transparent 65%), var(--app-usage-bg);
}
.metric-label {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  color: var(--app-accent-muted);
  font-size: 12px;
}
.small-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #70a78b;
}
.usage-copy {
  min-width: 0;
}
.usage-number {
  overflow-wrap: anywhere;
  display: block;
  margin: 12px 0 3px;
  color: var(--app-accent-strong);
  font-size: 33px;
  line-height: 1.35;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -1px;
}
.usage-limit {
  margin: 0;
  color: var(--app-accent-muted);
  font-size: 11px;
  span {
    color: var(--app-accent-muted);
    margin-left: 6px;
  }
}
.remaining-tag {
  display: inline-flex;
  gap: 10px;
  align-items: center;
  margin-top: 16px;
  padding: 5px 9px;
  border: 1px solid var(--app-accent-border);
  background: var(--app-tag-bg);
  border-radius: 5px;
  font-size: 11px;
  color: var(--app-accent-muted);
  b {
    color: var(--app-accent-text);
    font-weight: 500;
  }
}
.usage-ring {
  position: relative;
  width: 116px;
  height: 116px;
  flex-shrink: 0;
  border-radius: 50%;
  background: conic-gradient(var(--ring-color) var(--progress), var(--app-ring-track) 0);
  padding: 8px;
  div {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border: 5px solid var(--app-ring-bg);
    border-radius: 50%;
    background: var(--app-ring-bg);
  }
  strong {
    font-weight: 600;
    color: var(--app-accent-text);
    font-size: 24px;
    line-height: 1.4;
    letter-spacing: -1px;
    small {
      font-size: 12px;
      margin-left: 2px;
    }
  }
  span {
    color: var(--app-accent-muted);
    font-size: 11px;
    margin-top: 3px;
  }
}
.exceeded {
  background: var(--app-warning-bg);
  border-color: var(--app-warning-border);
  .usage-ring div {
    background: var(--app-warning-bg);
    border-color: var(--app-warning-bg);
  }
  .remaining-tag b {
    color: var(--app-warning-strong);
  }
}
.metric-card {
  background: var(--app-surface);
  padding: 21px 25px;
}
.metric-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 13px;
}
.metric-icon {
  display: grid;
  place-items: center;
  width: 33px;
  height: 33px;
  border-radius: 10px;
  svg {
    width: 18px;
    height: 18px;
  }
  &.uplink {
    background: var(--app-uplink-bg);
    color: var(--app-uplink-text);
  }
  &.downlink {
    background: var(--app-downlink-bg);
    color: var(--app-downlink-text);
  }
}
.period-label {
  color: var(--app-text-muted);
  font-size: 11px;
}
.metric-number {
  display: block;
  margin-top: 7px;
  color: var(--app-text-heading);
  font-size: 27px;
  line-height: 1.4;
  font-weight: 550;
  letter-spacing: -0.6px;
  font-variant-numeric: tabular-nums;
}
.metric-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 15px 0 0;
  color: var(--app-text-muted);
  font-size: 11px;
}
.legend-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 2px;
  &.green {
    background: var(--chart-uplink);
  }
  &.blue {
    background: var(--chart-downlink);
  }
}
.primary-grid {
  display: grid;
  grid-template-columns: 1.65fr 1fr;
  gap: 23px;
  margin-bottom: 23px;
}
.panel {
  min-width: 0;
  padding: 23px 25px;
  border: 1px solid var(--app-border);
  border-radius: 16px;
  background: var(--app-surface);
}
.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  h2 {
    margin: 0;
    color: var(--app-text-heading);
    font-size: 15px;
    line-height: 1.5;
    font-weight: 600;
  }
  p {
    margin: 6px 0 0;
    color: var(--app-text-muted);
    font-size: 11px;
  }
}
.range-label {
  padding: 6px 9px;
  color: var(--app-text-subtle);
  font-size: 11px;
  border: 1px solid var(--app-border-subtle);
  border-radius: 6px;
  background: var(--app-surface-muted);
}
.chart-legend {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
  color: var(--app-text-muted);
  font-size: 11px;
  span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
}
.daily-panel > .chart-legend {
  margin-top: 6px;
  margin-bottom: 5px;
}
.daily-panel {
  display: flex;
  flex-direction: column;
}
.chart-area {
  position: relative;
  width: 100%;
}
.daily-chart {
  flex: 1;
  min-height: 238px;
}
.chart-placeholder {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: var(--app-surface-overlay);
  color: var(--app-text-muted);
  font-size: 12px;
}
.cycle-panel {
  display: flex;
  flex-direction: column;
}
.cycle-type {
  color: var(--app-accent-muted);
  background: var(--app-accent-soft);
  padding: 4px 8px;
  border-radius: 5px;
  font-size: 11px;
}
.cycle-dates {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 13px;
  color: var(--app-text-subtle);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  svg {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
  }
  .date-connector {
    color: var(--app-text-subtle);
  }
}
.cycle-comparison {
  display: flex;
  flex-direction: column;
  gap: 19px;
  margin-top: 23px;
  padding: 18px 16px;
  background: var(--app-surface-subtle);
  border: 1px solid var(--app-border-subtle);
  border-radius: 11px;
}
.comparison-row {
  --progress-color: var(--app-progress-time);
}
.traffic-progress {
  --progress-color: var(--app-progress-traffic);
  &.is-exceeded {
    --progress-color: var(--app-warning-strong);
    .progress-heading strong,
    .progress-caption > span:last-child {
      color: var(--app-warning-strong);
    }
  }
}
.progress-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 9px;
  color: var(--app-accent-text);
  font-size: 12px;
  > span {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  strong {
    color: var(--app-accent-text);
    font-size: 16px;
    font-weight: 550;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }
  small {
    margin-left: 2px;
    font-size: 11px;
  }
}
.progress-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--progress-color);
}
.progress-track {
  height: 7px;
  overflow: hidden;
  border-radius: 5px;
  background: var(--app-progress-track);
  span {
    display: block;
    height: 100%;
    background: var(--progress-color);
    border-radius: inherit;
  }
}
.progress-caption {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 10px;
  margin: 8px 0 0;
  color: var(--app-text-subtle);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.progress-unavailable {
  margin: 0;
  color: var(--app-text-subtle);
  font-size: 11px;
}
.cycle-details {
  display: flex;
  flex-direction: column;
  gap: 11px;
  margin: 18px 0;
  div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  dt {
    color: var(--app-text-muted);
    font-size: 11px;
    flex-shrink: 0;
  }
  dd {
    margin: 0;
    color: var(--app-accent-muted);
    font-size: 11px;
    text-align: right;
    min-width: 0;
    overflow-wrap: anywhere;
    code {
      display: block;
      max-height: 50px;
      overflow: auto;
      font-family: monospace;
    }
  }
}
.cycle-actions {
  display: flex;
  gap: 9px;
  margin-top: auto;
  padding-top: 17px;
  border-top: 1px solid var(--app-border-subtle);
  .el-button {
    flex: 1;
    min-width: 0;
    margin: 0;
    height: 33px;
    padding: 8px;
    font-size: 11px;
    color: var(--app-text-muted);
    border-color: var(--app-border);
  }
  .el-button:first-child {
    background: var(--app-accent-soft);
    color: var(--app-accent-text);
  }
}
.cycle-empty {
  display: grid;
  place-items: center;
  flex: 1;
  min-height: 200px;
  color: var(--app-text-muted);
  font-size: 12px;
}
.secondary-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 23px;
}
.compact-chart {
  height: 180px;
  margin-top: 14px;
}
.dashboard-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 2px 2px;
  color: var(--app-text-muted);
  font-size: 11px;
}
.server-details {
  min-width: 0;
  max-width: 100%;
  display: flex;
  align-items: center;
  gap: 21px;
  span {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
    display: flex;
    align-items: center;
    gap: 5px;
  }
  svg {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
  }
}
.modify-description {
  margin: 5px 0 24px;
  color: var(--app-text-muted);
  font-size: 13px;
  line-height: 1.8;
}
.modify-example {
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: var(--app-surface-subtle);
  color: var(--app-text-muted);
  font-size: 11px;
  line-height: 1.8;
}
:deep(.el-input-number) {
  width: 100%;
}

@media (max-width: 1080px) {
  .header-inner,
  .dashboard-main {
    padding-left: 24px;
    padding-right: 24px;
  }
  .summary-grid {
    grid-template-columns: 1.6fr 1fr 1fr;
    gap: 16px;
  }
  .usage-card {
    padding: 22px;
    gap: 10px;
  }
  .usage-number {
    font-size: 27px;
  }
  .usage-ring {
    width: 96px;
    height: 96px;
    padding: 6px;
    strong {
      font-size: 21px;
    }
  }
  .metric-card {
    padding: 20px;
  }
  .metric-number {
    font-size: 24px;
  }
  .primary-grid {
    grid-template-columns: 1.5fr 1fr;
    gap: 16px;
  }
  .secondary-grid {
    gap: 16px;
  }
  .panel {
    padding: 22px 20px;
  }
}
@media (max-width: 760px) {
  .app-header {
    height: 65px;
  }
  .header-inner,
  .dashboard-main {
    padding-left: 20px;
    padding-right: 20px;
  }
  .app-brand {
    font-size: 16px;
  }
  .current-page {
    display: none;
  }
  .header-account {
    gap: 12px;
  }
  .logout-button span {
    display: none;
  }
  .dashboard-main {
    padding-top: 27px;
  }
  .page-heading h1 {
    font-size: 23px;
  }
  .today {
    display: none;
  }
  .summary-grid {
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .usage-card {
    grid-column: 1 / -1;
    padding: 23px 27px;
  }
  .usage-number {
    font-size: 32px;
  }
  .usage-ring {
    width: 112px;
    height: 112px;
    strong {
      font-size: 24px;
    }
  }
  .metric-card {
    padding: 19px 22px;
  }
  .primary-grid {
    grid-template-columns: 1fr;
    gap: 20px;
  }
  .secondary-grid {
    grid-template-columns: 1fr;
    gap: 20px;
  }
  .daily-chart {
    flex: none;
    height: 240px;
  }
  .cycle-panel {
    padding: 22px 25px;
  }
  .cycle-details {
    gap: 14px;
  }
  .cycle-actions .el-button {
    height: 38px;
  }
  .compact-chart {
    height: 210px;
  }
  .dashboard-footer {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
  .server-details {
    flex-wrap: wrap;
    gap: 12px;
  }
}
@media (max-width: 420px) {
  .connection-state {
    display: none;
  }
  .header-inner,
  .dashboard-main {
    padding-left: 16px;
    padding-right: 16px;
  }
  .current-page {
    display: none;
  }
  .page-heading {
    gap: 10px;
  }
  .page-heading p {
    font-size: 11px;
  }
  .heading-actions .el-button {
    padding: 9px 11px;
    font-size: 11px;
  }
  .metric-card {
    padding: 18px;
  }
  .metric-number {
    font-size: 22px;
  }
  .metric-note {
    font-size: 10px;
  }
  .usage-card {
    padding: 22px;
  }
  .usage-ring {
    width: 100px;
    height: 100px;
  }
  .usage-number {
    font-size: 29px;
  }
  .panel {
    padding: 21px 18px;
  }
  .error-banner {
    align-items: flex-start;
    font-size: 11px;
  }
}
</style>
