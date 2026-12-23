import { describe, expect, it } from 'vitest';
import { escapeHtml, injectMeta } from './share.js';

const shell = `<html><head>
    <meta name="description" content="generic" />
    <meta property="og:title" content="CricketOS" />
    <meta property="og:description" content="generic" />
    <title>CricketOS</title>
  </head><body></body></html>`;

describe('injectMeta', () => {
  it('treats dollar signs in names literally', () => {
    const out = injectMeta(shell, { title: 'Pay $& get $1', description: 'x' }, 'https://x.test/');
    expect(out).toContain('<title>Pay $&amp; get $1 · CricketOS</title>'); // escaped, but not expanded as a pattern
    expect(out).toContain('</head>');
  });

  it('replaces the generic tags with match-specific ones', () => {
    const out = injectMeta(shell, { title: 'Lions vs Tigers', description: 'Lions 120/4 (14.2). Lions won by 6 wickets.' }, 'https://x.test/matches/1', 'https://x.test/icon-512.png');
    expect(out).toContain('<title>Lions vs Tigers · CricketOS</title>');
    expect(out).toContain('og:title" content="Lions vs Tigers"');
    expect(out).toContain('og:image" content="https://x.test/icon-512.png"');
    expect(out.match(/og:title/g)).toHaveLength(1);
    expect(out.match(/og:description/g)).toHaveLength(1);
    expect(out).not.toContain('content="generic"');
  });

  it('escapes anything a team or tournament name could use to break out of the attribute', () => {
    const out = injectMeta(shell, { title: '"><script>alert(1)</script>', description: `A&B's` }, 'https://x.test/?a="b"');
    expect(out).not.toContain('<script>');
    expect(out).toContain('&quot;&gt;&lt;script&gt;');
    expect(escapeHtml(`<&"'>`)).toBe('&lt;&amp;&quot;&#39;&gt;');
  });
});
