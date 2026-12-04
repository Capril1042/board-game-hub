import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type SubmitEvent } from 'react'
import { useNavigate } from 'react-router'

import { isApiError } from '../api/ApiError'
import { apiErrorMessage, shareCodeMessage, validationMessage } from '../api/errorMessages'
import { joinGameNight } from '../api/gameNights'
import { parseShareCode } from '../api/shareCode'
import { validateDisplayName } from '../api/validation'
import { SESSION_NOT_SAVED_STATE, gameNightPath } from '../app/gameNightNavigation'
import { participantSessions } from '../session/participantSession'
import { TextField } from './TextField'

type JoinFieldName = 'shareCode' | 'displayName'

type FieldErrors = Partial<Record<JoinFieldName, string>>

interface JoinInput {
  readonly shareCode: string
  readonly displayName: string
}

/** A game night this browser has already joined: its canonical code and the saved display name. */
interface ExistingSeat {
  readonly shareCode: string
  readonly displayName: string
  /** The saved session is kept only in memory, so the game night page should show its notice. */
  readonly sessionNotSaved: boolean
}

/**
 * Joins an existing game night with its share code and a display name, then opens its page. The
 * API layer saves the participant session; only the share code goes into the URL, and only a
 * "not saved" flag (never a session value) goes into the navigation state.
 *
 * If this browser already has a session for the code, nothing is sent: the form offers to continue
 * as the saved display name instead of adding a second participant.
 */
export function JoinGameNightForm() {
  const navigate = useNavigate()
  const [shareCode, setShareCode] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [existingSeat, setExistingSeat] = useState<ExistingSeat | null>(null)
  const shareCodeRef = useRef<HTMLInputElement>(null)
  const displayNameRef = useRef<HTMLInputElement>(null)

  const mutation = useMutation({
    // Wrapped so TanStack Query's own context argument is not passed as joinGameNight's options.
    mutationFn: (input: JoinInput) => joinGameNight(input.shareCode, { displayName: input.displayName }),
    onSuccess: (joined) => {
      void navigate(gameNightPath(joined.shareCode), {
        state: joined.storage === 'memoryOnly' ? SESSION_NOT_SAVED_STATE : undefined,
      })
    },
  })

  const serverFieldError = serverFieldErrorOf(mutation.error)
  const formError = mutation.isError && serverFieldError === null ? apiErrorMessage(mutation.error) : undefined

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.isPending) {
      return
    }

    const code = parseShareCode(shareCode)
    if (code === null) {
      setExistingSeat(null)
      setFieldErrors({
        shareCode: shareCodeMessage(shareCode),
        displayName: displayNameErrorOf(displayName),
      })
      shareCodeRef.current?.focus()
      return
    }

    // Already joined from this browser: offer the saved seat rather than creating a second one.
    const saved = participantSessions.loadSession(code)
    if (saved !== null) {
      setFieldErrors({})
      mutation.reset()
      setExistingSeat({
        shareCode: code,
        displayName: saved.displayName,
        sessionNotSaved: participantSessions.isMemoryOnly(code),
      })
      return
    }
    setExistingSeat(null)

    const displayNameResult = validateDisplayName(displayName)
    if (!displayNameResult.ok) {
      setFieldErrors({ displayName: validationMessage('displayName', displayNameResult) })
      displayNameRef.current?.focus()
      return
    }
    setFieldErrors({})
    mutation.mutate({ shareCode: code, displayName: displayNameResult.value })
  }

  function errorFor(field: JoinFieldName): string | undefined {
    return fieldErrors[field] ?? (serverFieldError?.field === field ? serverFieldError.message : undefined)
  }

  /**
   * Clears a field's error once it is edited: its client-side error and, if the server's error
   * named this field, that error too. The other field's errors are left alone.
   */
  function clearFieldError(field: JoinFieldName) {
    setFieldErrors((errors) => ({ ...errors, [field]: undefined }))
    if (serverFieldError?.field === field) {
      // The server error names only this field, so dropping the failed result affects no other.
      mutation.reset()
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <TextField
        ref={shareCodeRef}
        label="Share code"
        name="shareCode"
        value={shareCode}
        onChange={(value) => {
          setShareCode(value)
          setExistingSeat(null)
          clearFieldError('shareCode')
        }}
        error={errorFor('shareCode')}
        placeholder="10 letters and numbers"
        autoComplete="off"
        autoCapitalize="characters"
      />
      <TextField
        ref={displayNameRef}
        label="Your name"
        name="displayName"
        value={displayName}
        onChange={(value) => {
          setDisplayName(value)
          clearFieldError('displayName')
        }}
        error={errorFor('displayName')}
        placeholder="How friends will see you"
        autoComplete="nickname"
      />

      {existingSeat !== null && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-accent-400/30 bg-accent-400/10 px-4 py-3 text-sm text-cream-200"
        >
          <p>
            You’ve already joined this game night as{' '}
            <strong className="font-semibold text-cream-50">{existingSeat.displayName}</strong>. We’ll take you
            back to it instead of adding you again.
          </p>
          <button
            type="button"
            onClick={() => {
              void navigate(gameNightPath(existingSeat.shareCode), {
                state: existingSeat.sessionNotSaved ? SESSION_NOT_SAVED_STATE : undefined,
              })
            }}
            className="self-start rounded-pill border border-accent-400/50 px-4 py-2 font-semibold text-accent-300 transition hover:bg-accent-400/15 active:scale-[0.98]"
          >
            Continue as {existingSeat.displayName}
          </button>
        </div>
      )}

      {formError !== undefined && (
        <p role="alert" className="rounded-xl border border-danger-400/30 bg-danger-400/10 px-4 py-3 text-sm text-danger-300">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={mutation.isPending}
        className="mt-1 rounded-pill bg-accent-400 px-6 py-3 font-semibold text-night-950 shadow-glow transition hover:bg-accent-300 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 disabled:active:scale-100"
      >
        {mutation.isPending ? 'Pulling up a chair…' : 'Join game night'}
      </button>
    </form>
  )
}

/** The client-side error for a display name, or undefined if it is valid. */
function displayNameErrorOf(raw: string): string | undefined {
  const result = validateDisplayName(raw)
  return result.ok ? undefined : validationMessage('displayName', result)
}

/** The field a server error belongs to, with its message; null for errors shown for the whole form. */
function serverFieldErrorOf(error: unknown): { readonly field: JoinFieldName; readonly message: string } | null {
  if (!isApiError(error)) {
    return null
  }
  switch (error.code) {
    case 'GAME_NIGHT_NOT_FOUND':
    case 'INVALID_SHARE_CODE':
      return { field: 'shareCode', message: apiErrorMessage(error) }
    case 'DISPLAY_NAME_TAKEN':
      return { field: 'displayName', message: apiErrorMessage(error) }
    case 'INVALID_INPUT':
      return error.field === 'displayName'
        ? { field: 'displayName', message: 'That name wasn’t accepted. Check it and try again.' }
        : null
    default:
      return null
  }
}
