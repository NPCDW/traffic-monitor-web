import {createApp} from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import "./styles/common.scss";
import "./styles/reset.scss";
import "./styles/var.scss";
import './style.css'
import App from './App.vue'
import router from './router'
import { useThemeStore } from './store/theme'

const pinia = createPinia()
const app = createApp(App)

app.use(pinia)
useThemeStore(pinia)
app.use(router)

app.mount('#app')
