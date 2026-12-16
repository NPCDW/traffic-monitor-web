import {createApp} from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/dist/index.css'
import "./styles/common.scss";
import "./styles/reset.scss";
import "./styles/var.scss";
import './style.css'
import App from './App.vue'
import router from './router'

const pinia = createPinia()
const app = createApp(App)

app.use(pinia)
app.use(router)

app.mount('#app')
