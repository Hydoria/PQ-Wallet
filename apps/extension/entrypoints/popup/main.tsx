import { SessionBoundary } from '@/ui/session';
// 弹窗：与完整页面共用同一个外壳（App），用紧凑布局，只放日常操作。
// 长流程（创建导入、助记词、备份、保险箱管理、设置）跳到完整页面；批准交易仍在独立的确认窗口。
import { watchBackground } from '@/ui/stale';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../ui/ui.css';
import { App } from '../wallet/App';

watchBackground();
createRoot(document.getElementById('root')!).render(<StrictMode><SessionBoundary><App compact /></SessionBoundary></StrictMode>);
