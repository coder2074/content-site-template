import { describe, expect, it } from 'vitest'
import { absoluteMediaLinks, absoluteUrl, mediaLinkPath, parseContentBaseUrl, presignGet, rewriteSiteLinks, signingTime, siteMediaPath, siteMediaUrl, siteReadKey } from './siteFiles'

const BASE = 'https://bucket.s3.us-east-1.amazonaws.com/a1b2c3d4/my-site'

describe('presignGet', () => {
  it('matches the example in the AWS S3 docs (query-string auth)', async () => {
    const url = await presignGet(
      'examplebucket.s3.amazonaws.com',
      'us-east-1',
      'test.txt',
      { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
      new Date('2013-05-24T00:00:00Z'),
      86400,
    )
    expect(url).toBe(
      'https://examplebucket.s3.amazonaws.com/test.txt' +
      '?X-Amz-Algorithm=AWS4-HMAC-SHA256' +
      '&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request' +
      '&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host' +
      '&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    )
  })

  it('encodes keys but keeps the slashes', async () => {
    const url = await presignGet('b.s3.us-east-1.amazonaws.com', 'us-east-1', 'f/a b+c.jpg',
      { accessKeyId: 'A', secretAccessKey: 'S' }, new Date('2026-12-14T10:00:00Z'), 60)
    expect(url.startsWith('https://b.s3.us-east-1.amazonaws.com/f/a%20b%2Bc.jpg?')).toBe(true)
  })

  it('gives the same link for the whole hour', async () => {
    const key = { accessKeyId: 'A', secretAccessKey: 'S' }
    const sign = (iso: string) => presignGet('h', 'us-east-1', 'k', key, signingTime(new Date(iso)), 7200)
    expect(await sign('2026-12-14T10:00:01Z')).toBe(await sign('2026-12-14T10:59:59Z'))
    expect(await sign('2026-12-14T10:59:59Z')).not.toBe(await sign('2026-12-14T11:00:00Z'))
  })
})

describe('parseContentBaseUrl', () => {
  it('reads bucket, region and folder', () => {
    expect(parseContentBaseUrl(BASE)).toEqual({
      origin: 'https://bucket.s3.us-east-1.amazonaws.com',
      host: 'bucket.s3.us-east-1.amazonaws.com',
      bucket: 'bucket',
      region: 'us-east-1',
      prefix: 'a1b2c3d4/my-site',
    })
    expect(parseContentBaseUrl('https://example.com/x')).toBeNull()
    expect(parseContentBaseUrl(undefined)).toBeNull()
  })
})

describe('siteMediaUrl', () => {
  it('turns links into the site folder into /media/ links on login builds', () => {
    expect(siteMediaUrl(`${BASE}/articles/a/images/hero.jpg`, true, BASE)).toBe('/media/articles/a/images/hero.jpg')
    expect(siteMediaUrl('https://bucket.s3.amazonaws.com/a1b2c3d4/my-site/logo.png?t=1', true, BASE)).toBe('/media/logo.png')
  })

  it('leaves other links alone', () => {
    expect(siteMediaUrl('https://m.media-amazon.com/images/I/x.jpg', true, BASE)).toBe('https://m.media-amazon.com/images/I/x.jpg')
    expect(siteMediaUrl('https://bucket.s3.amazonaws.com/a1b2c3d4/my-site-2/logo.png', true, BASE))
      .toBe('https://bucket.s3.amazonaws.com/a1b2c3d4/my-site-2/logo.png')
    expect(siteMediaUrl('', true, BASE)).toBe('')
  })

  it('changes nothing on static builds', () => {
    expect(siteMediaUrl(`${BASE}/logo.png`, false, BASE)).toBe(`${BASE}/logo.png`)
  })
})

describe('siteReadKey', () => {
  it('needs both parts', () => {
    expect(siteReadKey({ SITE_READ_AWS_ACCESS_KEY_ID: 'A' })).toBeNull()
    expect(siteReadKey({ SITE_READ_AWS_ACCESS_KEY_ID: 'A', SITE_READ_AWS_SECRET_ACCESS_KEY: 'S' }))
      .toEqual({ accessKeyId: 'A', secretAccessKey: 'S' })
  })
})

describe('rewriteSiteLinks and friends', () => {
  const B = 'https://bucket.s3.us-east-1.amazonaws.com/a1b2c3d4/my-site'

  it('rewrites every link into the folder, including inside markdown, on login builds', () => {
    const data = {
      logo: { url: `${B}/logo.png` },
      body_markdown: `Intro ![x](${B}/articles/a/images/p.jpg) and ![y](https://bucket.s3.amazonaws.com/a1b2c3d4/my-site/media/uploads/q.jpg).`,
      other: ['https://m.media-amazon.com/x.jpg', `${B}-2/logo.png`],
      n: 3,
    }
    expect(rewriteSiteLinks(data, true, B)).toEqual({
      logo: { url: '/media/logo.png' },
      body_markdown: 'Intro ![x](/media/articles/a/images/p.jpg) and ![y](/media/media/uploads/q.jpg).',
      other: ['https://m.media-amazon.com/x.jpg', `${B}-2/logo.png`],
      n: 3,
    })
  })

  it('changes nothing on static builds', () => {
    const data = { logo: { url: `${B}/logo.png` } }
    expect(rewriteSiteLinks(data, false, B)).toBe(data)
    expect(siteMediaPath('logo.png', true)).toBe('/media/logo.png')
  })

  it('makes media links absolute for og:image and JSON-LD', () => {
    expect(absoluteUrl('/media/logo.png', 'https://x.com')).toBe('https://x.com/media/logo.png')
    expect(absoluteUrl('https://a/b.png', 'https://x.com')).toBe('https://a/b.png')
    expect(absoluteMediaLinks({ image: ['/media/a.jpg'], name: '/media is cool' }, 'https://x.com'))
      .toEqual({ image: ['https://x.com/media/a.jpg'], name: '/media is cool' })
    expect(mediaLinkPath('/media/favicon.png')).toBe('favicon.png')
    expect(mediaLinkPath('https://a/favicon.png')).toBeNull()
  })
})
