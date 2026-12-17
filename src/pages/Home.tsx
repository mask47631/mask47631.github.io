import { Link } from 'react-router';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { CATEGORIES, tools } from '../tools';

export default function Home() {
  usePageTitle();

  return (
    <Layout home wide>
      <p className="lead">纯前端小工具，打开即用，数据只在浏览器本地处理。</p>
      <nav className="cat-nav" aria-label="工具分类">
        {CATEGORIES.map((category) => (
          <a className="cat-chip" key={category.id} href={`#${category.id}`}>
            {category.label}
          </a>
        ))}
      </nav>
      {CATEGORIES.map((category) => {
        const items = tools.filter((tool) => tool.category === category.id);
        if (items.length === 0) return null;
        return (
          <section className="cat-section" key={category.id} id={category.id}>
            <h2 className="cat-title">
              {category.label}
              <span className="cat-count">{items.length} 个</span>
            </h2>
            <ul className="tool-list">
              {items.map((tool) => (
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
          </section>
        );
      })}
    </Layout>
  );
}
