import { describe, expect, it } from 'vitest'

import { ApiError, isApiError } from './ApiError'

describe('ApiError', () => {
  it('carries the problem fields and a message of just code and status', () => {
    const error = new ApiError({
      status: 400,
      code: 'INVALID_INPUT',
      detail: 'displayName is required',
      field: 'displayName',
      retryable: false,
    })

    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('ApiError')
    expect(error.message).toBe('INVALID_INPUT (400)')
    expect(error.status).toBe(400)
    expect(error.code).toBe('INVALID_INPUT')
    expect(error.detail).toBe('displayName is required')
    expect(error.field).toBe('displayName')
    expect(error.retryable).toBe(false)
  })

  it('leaves field undefined when not given', () => {
    const error = new ApiError({ status: 0, code: 'NETWORK_ERROR', detail: 'offline', retryable: true })

    expect(error.field).toBeUndefined()
  })

  it('serializes to JSON with its data and nothing from the request', () => {
    const error = new ApiError({ status: 409, code: 'VOTE_CONFLICT', detail: 'retry', retryable: true })

    expect(JSON.parse(JSON.stringify(error))).toEqual({
      name: 'ApiError',
      status: 409,
      code: 'VOTE_CONFLICT',
      detail: 'retry',
      retryable: true,
    })
  })

  it('accepts codes the frontend does not know yet', () => {
    const error = new ApiError({ status: 418, code: 'SOMETHING_NEW', detail: 'x', retryable: false })

    expect(error.code).toBe('SOMETHING_NEW')
  })
})

describe('isApiError', () => {
  it('recognizes ApiError instances only', () => {
    expect(isApiError(new ApiError({ status: 500, code: 'INTERNAL_ERROR', detail: 'x', retryable: false }))).toBe(true)
    expect(isApiError(new Error('INTERNAL_ERROR (500)'))).toBe(false)
    expect(isApiError({ name: 'ApiError', status: 500, code: 'INTERNAL_ERROR' })).toBe(false)
    expect(isApiError(null)).toBe(false)
  })
})
