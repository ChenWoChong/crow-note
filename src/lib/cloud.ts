// Non-secret connection metadata is the only part returned by the native client.
export const providers = {
  aws: 'Amazon S3',
  oss: '阿里云 OSS',
  r2: 'Cloudflare R2',
  worker: 'Cloudflare Worker · Crow Note',
  cos: '腾讯云 COS',
  obs: '华为云 OBS',
  gcs: 'Google Cloud Storage',
  azure: 'Azure Blob Storage',
  s3: '其他 S3 兼容存储',
  webdav: 'WebDAV',
} as const

export type Provider = keyof typeof providers
export type CloudTarget = { provider: Provider, url: string, region: string, bucket: string }
export type CloudProfile = { target: CloudTarget, active: boolean, manual: boolean }
export type Connection = { target: CloudTarget, manual: boolean,
  credentials?: { access: string, secret: string, session: string } }
export type CloudAction = ({ kind: 'connect' } & Connection)
  | { kind: 'mode', manual: boolean } | { kind: 'forget', target: CloudTarget }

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
  const provider = field(data, 'provider') as Provider
  if (provider === 'worker' || provider === 'webdav') {
    return { provider, url: endpoint(field(data, 'url')), region: '', bucket: '' }
  }

  const bucket = field(data, 'bucket')
  const account = field(data, 'account')
  const prefix = field(data, 'prefix').replace(/^\/+|\/+$/g, '')
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('..')) {
    throw new Error('请核对存储桶或容器名称，填写名称本身，无需域名')
  }
  if (prefix && prefix.split('/').some(part => !/^[a-zA-Z0-9._~-]+$/.test(part) || /^\.{1,2}$/.test(part))) {
    throw new Error('目录请用英文、数字、短横线、下划线或点，多层目录用 / 分隔')
  }
  let region = field(data, 'region')
  let base: string
  switch (provider) {
    case 'aws': {
      const domain = region.startsWith('cn-') ? 'amazonaws.com.cn' : 'amazonaws.com'
      const host = `s3.${region}.${domain}`
      base = bucket.includes('.') ? `https://${host}/${bucket}` : `https://${bucket}.${host}`
      break
    }
    case 'oss':
      if (region.startsWith('oss-') || bucket.includes('.')) throw new Error('OSS 地域请填 cn-hangzhou 等地域 ID，桶名不能含点')
      base = `https://${bucket}.oss-${region}.aliyuncs.com`
      break
    case 'cos':
      if (!/-\d+$/.test(bucket)) throw new Error('COS 桶名需包含末尾的 APPID')
      base = `https://${bucket}.cos.${region}.myqcloud.com`
      break
    case 'obs':
      base = `https://${bucket}.obs.${region}.myhuaweicloud.com`
      break
    case 'r2':
      if (!/^[a-f0-9]{32}$/i.test(account)) throw new Error('请填写 Cloudflare 的 32 位账户 ID')
      region = 'auto'
      base = `https://${account}.r2.cloudflarestorage.com/${bucket}`
      break
    case 'gcs':
      region = 'auto'
      base = `https://storage.googleapis.com/${bucket}`
      break
    case 'azure':
      if (!/^[a-z0-9]{3,24}$/.test(account) || /[.]|--/.test(bucket)) throw new Error('请核对存储账户名和容器名')
      region = ''
      base = `https://${account}.blob.core.windows.net/${bucket}`
      break
    case 's3': {
      const url = new URL(endpoint(field(data, 'url')))
      if (field(data, 'style') === 'host') {
        if (url.hostname.includes(':') || /^[0-9.]+$/.test(url.hostname)) throw new Error('IP 地址请使用路径式寻址')
        url.hostname = bucket + '.' + url.hostname
      } else {
        url.pathname = url.pathname.replace(/\/+$/, '') + '/' + bucket
      }
      base = url.href.replace(/\/+$/, '')
      break
    }
    default:
      throw new Error('请选择云存储服务')
  }
  if (provider !== 'azure' && !/^[a-z0-9-]+$/.test(region)) throw new Error('请填写正确的区域 ID')
  return { provider, url: endpoint(prefix ? base + '/' + prefix : base), region, bucket: provider === 'oss' ? bucket : '' }
}

export function connection(data: FormData, target = targetFor(data)): Connection {
  const secret = target.provider === 'webdav' ? String(data.get('token') ?? '') : field(data, 'token')
  const access = field(data, 'access')
  if (!secret.trim() || (!['worker', 'azure'].includes(target.provider) && !access)) {
    throw new Error('请填写完整的访问凭据')
  }
  return { target, manual: field(data, 'mode') === 'manual',
    credentials: { access, secret, session: field(data, 'session') } }
}
