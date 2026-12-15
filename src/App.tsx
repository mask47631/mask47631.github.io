import { Route, Routes } from 'react-router';
import ToolPage from './components/ToolPage';
import AppIcons from './pages/AppIcons';
import Home from './pages/Home';
import MailTest from './pages/MailTest';
import NotFound from './pages/NotFound';
import { jsonTool, xmlTool } from './tools';

export default function App() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="json" element={<ToolPage tool={jsonTool} />} />
      <Route path="xml" element={<ToolPage tool={xmlTool} />} />
      <Route path="mail" element={<MailTest />} />
      <Route path="app-icons" element={<AppIcons />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
