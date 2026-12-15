import { Route, Routes } from 'react-router';
import ToolPage from './components/ToolPage';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import { jsonTool, xmlTool } from './tools';

export default function App() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="json" element={<ToolPage tool={jsonTool} />} />
      <Route path="xml" element={<ToolPage tool={xmlTool} />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
