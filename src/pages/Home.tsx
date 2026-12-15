import { Link } from 'react-router';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { tools } from '../tools';

export default function Home() {
  usePageTitle();

  return (
    <Layout home>
      <p className="lead">纯前端小工具，打开即用，数据只在浏览器本地处理。</p>
      <ul className="tool-list">
        {tools.map((tool) => (
          <li key={tool.path}>
            <Link className="tool-card" to={tool.path} target="_blank" rel="noopener">
              <span className="tool-name">{tool.title}</span>
              <span className="tool-desc">{tool.summary}</span>
              <span className="tool-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Layout>
  );
}
