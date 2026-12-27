// Non-secret connection metadata is the only part returned by the native client.
type Location = { bucket: string, region: string, account: string, url: string, style: string }
export type Preset = {
  name: string
  builtInNotifications?: boolean
  driver?: 's3' | 'webdav' | 'worker'
  url?: [label: string, example: string]
  account?: [label: string, example: string]
  bucket?: [label: string, example: string]
  region?: string
  fixedRegion?: string
  defaultRegion?: string
  signedBucket?: boolean
  checkVersioning?: boolean
  address?: (location: Location) => string
  access?: string | false
  secret?: string
  secretHint?: string
  preserveSpaces?: boolean
  session?: boolean
}

// Address builders never receive the credentials or the original form.
// An extra preset may use an existing native driver without a new journal format.
export const providers = {
  aws: {
    name: 'Amazon S3', region: 'us-west-2', session: true,
    address({ bucket, region }) {
      const domain = region.startsWith('cn-') ? 'amazonaws.com.cn' : 'amazonaws.com'
      const host = `s3.${region}.${domain}`
      return bucket.includes('.') ? `https://${host}/${bucket}` : `https://${bucket}.${host}`
    },
  },
  oss: {
    name: '阿里云 OSS', region: 'cn-hangzhou', session: true, signedBucket: true, checkVersioning: true,
    access: 'AccessKey ID', secret: 'AccessKey Secret',
    address({ bucket, region }) {
      if (region.startsWith('oss-') || bucket.includes('.')) throw new Error('OSS 地域请填 cn-hangzhou 等地域 ID，桶名不能含点')
      return `https://${bucket}.oss-${region}.aliyuncs.com`
    },
  },
  r2: {
    name: 'Cloudflare R2', account: ['Cloudflare 账户 ID', '32 位账户 ID'], fixedRegion: 'auto', session: true,
    address({ account, bucket }) {
      if (!/^[a-f0-9]{32}$/i.test(account)) throw new Error('请填写 Cloudflare 的 32 位账户 ID')
      return `https://${account}.r2.cloudflarestorage.com/${bucket}`
    },
  },
  worker: {
    name: 'Cloudflare Worker · Crow Note', url: ['服务地址', 'https://…workers.dev'],
    access: false, secret: '访问令牌', builtInNotifications: true,
  },
  cos: {
    name: '腾讯云 COS', region: 'ap-guangzhou', bucket: ['存储桶名称', 'notes-1250000000'],
    access: 'SecretId', secret: 'SecretKey', checkVersioning: true,
    address({ bucket, region }) {
      if (!/-\d+$/.test(bucket)) throw new Error('COS 桶名需包含末尾的 APPID')
      return `https://${bucket}.cos.${region}.myqcloud.com`
    },
  },
  obs: {
    name: '华为云 OBS', region: 'cn-north-4', checkVersioning: true, access: 'Access Key ID (AK)', secret: 'Secret Access Key (SK)',
    address: ({ bucket, region }) => `https://${bucket}.obs.${region}.myhuaweicloud.com`,
  },
  gcs: {
    name: 'Google Cloud Storage', fixedRegion: 'auto', access: 'HMAC Access ID', secret: 'HMAC Secret',
    address: ({ bucket }) => `https://storage.googleapis.com/${bucket}`,
  },
  azure: {
    name: 'Azure Blob Storage', account: ['存储账户名', 'mystorage'], bucket: ['容器名', 'my-notes'],
    access: false, secret: '容器 SAS 参数', secretHint: 'sv=…&sp=rcwd&…&sig=…', fixedRegion: '',
    address({ account, bucket }) {
      if (!/^[a-z0-9]{3,24}$/.test(account) || /[.]|--/.test(bucket)) throw new Error('请核对存储账户名和容器名')
      return `https://${account}.blob.core.windows.net/${bucket}`
    },
  },
  s3: {
    name: '其他 S3 兼容存储', url: ['服务端点（不含桶名）', 'https://s3.example.com'],
    region: 'us-east-1', defaultRegion: 'us-east-1', session: true,
    address({ url: raw, bucket, style }) {
      const url = new URL(endpoint(raw))
      if (style === 'host') {
        if (url.hostname.includes(':') || /^[0-9.]+$/.test(url.hostname)) throw new Error('IP 地址请使用路径式寻址')
        url.hostname = bucket + '.' + url.hostname
      } else {
        url.pathname = url.pathname.replace(/\/+$/, '') + '/' + bucket
      }
      return url.href.replace(/\/+$/, '')
    },
  },
  webdav: {
    name: 'WebDAV', url: ['已创建的 WebDAV 目录地址', 'https://…/remote.php/dav/files/user/Crow/'],
    access: '用户名', secret: '应用密码', preserveSpaces: true,
  },
} satisfies Record<string, Preset>

export type Provider = keyof typeof providers
export type CloudTarget = { provider: Provider, url: string, region: string, bucket: string }
export type CloudProfile = { target: CloudTarget, active: boolean, manual: boolean }
export type Connection = { target: CloudTarget, manual: boolean,
  credentials?: { access: string, secret: string, session: string } }
export type CloudAction = ({ kind: 'connect' } & Connection)
  | { kind: 'mode', manual: boolean } | { kind: 'forget', target: CloudTarget }
export type RelayAction = { kind: 'status' | 'disable' } | { kind: 'enable', url: string, token: string }

const field = (data: FormData, name: string) => String(data.get(name) ?? '').trim()

function endpoint(raw: string) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('请填写完整的服务地址')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('请使用 HTTPS 地址，只有本机测试允许 HTTP')
  }
  if (url.username || url.password || /[?#\\]/.test(raw) || /(^|\/)(\.|%2e){1,2}(\/|$)/i.test(raw)) {
    throw new Error('地址中不能含有账号、密钥、查询参数或相对路径')
  }
  return url.href.replace(/\/+$/, '')
}

// Use the same final URL on both devices. A custom S3 endpoint is a service
// root, whereas WebDAV points to an existing directory and Worker to its API.
export function targetFor(data: FormData): CloudTarget {
  const name = field(data, 'provider') as Provider
  if (!Object.hasOwn(providers, name)) throw new Error('请选择云存储服务')
  const preset: Preset = providers[name]
  const provider = preset.driver ?? name
  const url = field(data, 'url')
  if (!preset.address) return { provider, url: endpoint(url), region: '', bucket: '' }

  const bucket = field(data, 'bucket')
  const account = field(data, 'account')
  const prefix = field(data, 'prefix').replace(/^\/+|\/+$/g, '')
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('..')) {
    throw new Error('请核对存储桶或容器名称，填写名称本身，无需域名')
  }
  if (prefix && prefix.split('/').some(part => !/^[a-zA-Z0-9._~-]+$/.test(part) || /^\.{1,2}$/.test(part))) {
    throw new Error('目录请用英文、数字、短横线、下划线或点，多层目录用 / 分隔')
  }
  const region = preset.fixedRegion ?? field(data, 'region')
  if (preset.fixedRegion !== '' && !/^[a-z0-9-]+$/.test(region)) throw new Error('请填写正确的区域 ID')
  const base = preset.address({ bucket, region, account, url, style: field(data, 'style') })
  return { provider, url: endpoint(prefix ? base + '/' + prefix : base), region, bucket: preset.signedBucket ? bucket : '' }
}

export function connection(data: FormData, target = targetFor(data)): Connection {
  const preset: Preset = providers[target.provider]
  const secret = preset.preserveSpaces ? String(data.get('token') ?? '') : field(data, 'token')
  const access = preset.access === false ? '' : field(data, 'access')
  if (!secret.trim() || (preset.access !== false && !access)) throw new Error('请填写完整的访问凭据')
  return { target, manual: field(data, 'mode') === 'manual',
    credentials: { access, secret, session: preset.session ? field(data, 'session') : '' } }
}
