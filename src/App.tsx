import { lazy, Suspense, type ReactNode } from 'react';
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
import { xmlTool } from './tools';

// 体积较大的页面按需加载
const WebShell = lazy(() => import('./pages/WebShell'));
const Codec = lazy(() => import('./pages/Codec'));
const TextTools = lazy(() => import('./pages/TextTools'));
const Convert = lazy(() => import('./pages/Convert'));
const Generator = lazy(() => import('./pages/Generator'));
const Keys = lazy(() => import('./pages/Keys'));
const Clock = lazy(() => import('./pages/Clock'));
const Currency = lazy(() => import('./pages/Currency'));
const ImageTool = lazy(() => import('./pages/ImageTool'));
const ColorTool = lazy(() => import('./pages/ColorTool'));
const AsciiArt = lazy(() => import('./pages/AsciiArt'));
const MemeMaker = lazy(() => import('./pages/MemeMaker'));
const PdfTool = lazy(() => import('./pages/PdfTool'));
const FileTool = lazy(() => import('./pages/FileTool'));
const GifTool = lazy(() => import('./pages/GifTool'));
const AudioTool = lazy(() => import('./pages/AudioTool'));
const Capture = lazy(() => import('./pages/Capture'));
const Hardware = lazy(() => import('./pages/Hardware'));
const FakeScreen = lazy(() => import('./pages/FakeScreen'));
const JsonTool = lazy(() => import('./pages/JsonTool'));
const Units = lazy(() => import('./pages/Units'));
const Barcode = lazy(() => import('./pages/Barcode'));
const Calc = lazy(() => import('./pages/Calc'));
const SpeedTest = lazy(() => import('./pages/SpeedTest'));
const DeviceTest = lazy(() => import('./pages/DeviceTest'));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p className="status">正在加载…</p>}>{children}</Suspense>;
}

export default function App() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="json" element={<Lazy><JsonTool /></Lazy>} />
      <Route path="xml" element={<ToolPage tool={xmlTool} />} />
      <Route path="mail" element={<MailTest />} />
      <Route path="app-icons" element={<AppIcons />} />
      <Route path="pixel" element={<PixelArt />} />
      <Route path="svg" element={<SvgTool />} />
      <Route path="tweet-media" element={<TweetMedia />} />
      <Route path="p2p" element={<FileTransfer />} />
      <Route path="timestamp" element={<Timestamp />} />
      <Route path="ip" element={<IpCheck />} />
      <Route path="speedtest" element={<Lazy><SpeedTest /></Lazy>} />
      <Route path="api" element={<ApiClient />} />
      <Route path="codec" element={<Lazy><Codec /></Lazy>} />
      <Route path="text" element={<Lazy><TextTools /></Lazy>} />
      <Route path="convert" element={<Lazy><Convert /></Lazy>} />
      <Route path="generator" element={<Lazy><Generator /></Lazy>} />
      <Route path="keys" element={<Lazy><Keys /></Lazy>} />
      <Route path="clock" element={<Lazy><Clock /></Lazy>} />
      <Route path="currency" element={<Lazy><Currency /></Lazy>} />
      <Route path="units" element={<Lazy><Units /></Lazy>} />
      <Route path="calc" element={<Lazy><Calc /></Lazy>} />
      <Route path="image" element={<Lazy><ImageTool /></Lazy>} />
      <Route path="color" element={<Lazy><ColorTool /></Lazy>} />
      <Route path="ascii" element={<Lazy><AsciiArt /></Lazy>} />
      <Route path="meme" element={<Lazy><MemeMaker /></Lazy>} />
      <Route path="pdf" element={<Lazy><PdfTool /></Lazy>} />
      <Route path="file" element={<Lazy><FileTool /></Lazy>} />
      <Route path="gif" element={<Lazy><GifTool /></Lazy>} />
      <Route path="audio" element={<Lazy><AudioTool /></Lazy>} />
      <Route path="capture" element={<Lazy><Capture /></Lazy>} />
      <Route path="hardware" element={<Lazy><Hardware /></Lazy>} />
      <Route path="fake-screen" element={<Lazy><FakeScreen /></Lazy>} />
      <Route path="barcode" element={<Lazy><Barcode /></Lazy>} />
      <Route path="device-test" element={<Lazy><DeviceTest /></Lazy>} />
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
