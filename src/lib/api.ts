import { NextResponse } from 'next/server'

export class ApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status = 400, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

// BigInt مبالغ به عدد در پاسخ JSON تبدیل می‌شود (مقادیر زیر 2^53 دقیق هستند)
const jsonReplacer = (_key: string, value: unknown) => (typeof value === 'bigint' ? Number(value) : value)

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return new NextResponse(JSON.stringify({ ok: true, data }, jsonReplacer), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export function jsonErr(message: string, status = 400, code?: string): NextResponse {
  return new NextResponse(JSON.stringify({ ok: false, message, code: code ?? null }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (error) {
    if (error instanceof ApiError) return jsonErr(error.message, error.status, error.code)
    console.error('[api]', error)
    return jsonErr('خطای داخلی سرور', 500)
  }
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T
  } catch {
    throw new ApiError('بدنه درخواست نامعتبر است', 400, 'BAD_BODY')
  }
}
