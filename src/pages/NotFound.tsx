import { Link } from 'react-router';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';

export default function NotFound() {
  usePageTitle('页面不存在');

  return (
    <Layout>
      <h1 className="page-title">页面不存在</h1>
      <p className="lead">这个地址没有对应的工具，可能已经改名或被移除。</p>
      <Link className="btn" to="/">
        返回首页
      </Link>
    </Layout>
  );
}
