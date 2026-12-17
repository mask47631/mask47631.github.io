import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import ToolPage from './components/ToolPage';
import ApiClient from './pages/ApiClient';
import AppIcons from './pages/AppIcons';
import FileTransfer from './pages/FileTransfer';
import Home from './pages/Home';
import IpCheck from './pages/IpCheck';
import MailTest from './pages/MailTest';
import NotFound from './pages/NotFound';
import PixelArt from './pages/PixelArt';
import SvgTool from './pages/SvgTool';
import Timestamp from './pages/Timestamp';
import TweetMedia from './pages/TweetMedia';
import { jsonTool, xmlTool } from './tools';

// 终端模拟器体积较大，按需加载
const WebShell = lazy(() => import('./pages/WebShell'));

export default function App() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="json" element={<ToolPage tool={jsonTool} />} />
      <Route path="xml" element={<ToolPage tool={xmlTool} />} />
      <Route path="mail" element={<MailTest />} />
      <Route path="app-icons" element={<AppIcons />} />
      <Route path="pixel" element={<PixelArt />} />
      <Route path="svg" element={<SvgTool />} />
      <Route path="tweet-media" element={<TweetMedia />} />
      <Route path="p2p" element={<FileTransfer />} />
      <Route path="timestamp" element={<Timestamp />} />
      <Route path="ip" element={<IpCheck />} />
      <Route path="api" element={<ApiClient />} />
      <Route
        path="shell"
        element={
          <Suspense fallback={<p className="status">正在加载…</p>}>
            <WebShell />
          </Suspense>
        }
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
