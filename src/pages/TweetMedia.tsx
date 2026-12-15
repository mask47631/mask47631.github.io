import { useRef, useState, type FormEvent } from 'react';
import Layout from '../components/Layout';
import { usePageTitle } from '../hooks/usePageTitle';
import { fetchTweet, mediaFileName, parseTweetLink, type Tweet, type TweetMedia } from '../lib/tweet';

type Message = { text: string; kind: '' | 'ok' | 'error' };

function describe(item: TweetMedia): string {
  const label = item.type === 'video' ? '视频' : item.type === 'gif' ? '动图' : '图片';
  const size = item.width && item.height ? ` ${item.width}×${item.height}` : '';
  if (item.type === 'photo' || item.duration === null) return label + size;
  const seconds = Math.round(item.duration);
  return `${label}${size} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function TweetMedia() {
  usePageTitle('推文媒体下载');

  const [link, setLink] = useState('');
  const [tweet, setTweet] = useState<Tweet | null>(null);
  const [message, setMessage] = useState<Message>({ text: '', kind: '' });
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);
  // 连续提交时，只采用最后一次请求的结果
  const request = useRef(0);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = ++request.current;
    const id = parseTweetLink(link);
    if (!id) {
      setBusy(false);
      setTweet(null);
      setMessage({
        text: '请输入推文链接，例如 https://x.com/用户名/status/1234567890',
        kind: 'error'
      });
      return;
    }

    setBusy(true);
    setMessage({ text: '正在解析…', kind: '' });
    try {
      const result = await fetchTweet(id);
      if (current !== request.current) return;
      setTweet(result);
      setMessage(
        result.media.length
          ? { text: `找到 ${result.media.length} 个媒体文件。`, kind: 'ok' }
          : { text: '这条推文没有图片或视频。', kind: '' }
      );
    } catch (cause) {
      if (current !== request.current) return;
      setTweet(null);
      setMessage({
        text: cause instanceof Error ? cause.message : '解析失败，请稍后重试',
        kind: 'error'
      });
    } finally {
      if (current === request.current) setBusy(false);
    }
  }

  async function download(item: TweetMedia, index: number) {
    if (!tweet) return;
    setDownloading(index);
    try {
      const response = await fetch(item.url, { referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('download failed');
      const url = URL.createObjectURL(await response.blob());
      const name = mediaFileName(tweet.id, index, item);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ text: `已开始下载 ${name}。`, kind: 'ok' });
    } catch {
      window.open(item.url, '_blank', 'noopener');
      setMessage({ text: '无法直接下载，已在新标签页打开原文件，可以右键另存。', kind: '' });
    } finally {
      setDownloading(null);
    }
  }

  return (
    <Layout>
      <h1 className="page-title">推文媒体下载</h1>
      <p className="lead">
        粘贴 X（推特）的推文链接，下载其中的图片和视频。推文数据通过 FxTwitter 的公开接口获取，媒体文件直接从 X 的服务器下载。
      </p>

      <form className="tweet-form" onSubmit={handleSubmit}>
        <input
          value={link}
          onChange={(event) => setLink(event.target.value)}
          placeholder="https://x.com/用户名/status/1234567890"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="推文链接"
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? '正在解析…' : '解析'}
        </button>
      </form>

      <p
        className={message.kind ? `status ${message.kind}` : 'status'}
        role="status"
        aria-live="polite"
      >
        {message.text}
      </p>

      {tweet && (
        <article className="tweet">
          <header className="tweet-author">
            {tweet.author.avatarUrl && (
              <img src={tweet.author.avatarUrl} alt="" width={40} height={40} />
            )}
            <div className="tweet-names">
              <span className="tweet-name">{tweet.author.name}</span>
              <span className="tweet-handle">@{tweet.author.screenName}</span>
            </div>
            {tweet.url && (
              <a className="tweet-link" href={tweet.url} target="_blank" rel="noopener">
                原推文 ↗
              </a>
            )}
          </header>
          {tweet.text && <p className="tweet-text">{tweet.text}</p>}

          {tweet.media.length > 0 && (
            <ul className="media-list">
              {tweet.media.map((item, index) => (
                <li className="media-item" key={item.url}>
                  {item.type === 'photo' ? (
                    <img src={item.url} alt="" loading="lazy" />
                  ) : (
                    <video
                      src={item.url}
                      poster={item.thumbnailUrl ?? undefined}
                      controls
                      preload="metadata"
                    />
                  )}
                  <div className="media-foot">
                    <span className="media-info">{describe(item)}</span>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => download(item, index)}
                      disabled={downloading === index}
                    >
                      {downloading === index ? '正在下载…' : '下载'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>
      )}
    </Layout>
  );
}
