import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type SubmitEvent } from 'react'

import { isApiError } from '../api/ApiError'
import { apiErrorMessage, validationMessage } from '../api/errorMessages'
import { joinGameNight } from '../api/gameNights'
import type { Uuid } from '../api/types'
import { validateDisplayName } from '../api/validation'
import { participantSessions } from '../session/participantSession'
import { TextField } from './TextField'

/** Who this browser now is in the game night, without the token. */
export interface JoinedSeat {
  /** This browser's participant id; public, as every overview lists it. */
  readonly participantId: Uuid
  readonly displayName: string
  /** True after a join sent from this form; false for a seat that was already saved and is adopted. */
  readonly isNewJoin: boolean
  /** The session could not be saved to localStorage, so the page should show its not-saved notice. */
  readonly sessionNotSaved: boolean
}

interface JoinThisGameNightFormProps {
  /** The canonical share code of the game night whose page this form is on. */
  readonly shareCode: string
  /** Called once this browser has a seat: after a successful join, or when one was already saved. */
  readonly onJoined: (seat: JoinedSeat) => void
}

/**
 * Joins the game night whose page this is, with just a display name. The share code comes from the
 * URL. The API layer saves the participant session; only the display name and a "not saved" flag
 * are passed on, never the token.
 *
 * If a session for this game night appeared since the page loaded (another tab, or the home page),
 * nothing is sent: that seat is adopted instead of adding a second participant.
 */
export function JoinThisGameNightForm({ shareCode, onJoined }: JoinThisGameNightFormProps) {
  const [displayName, setDisplayName] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>(undefined)
  const displayNameRef = useRef<HTMLInputElement>(null)

  const mutation = useMutation({
    mutationFn: (name: string) => joinGameNight(shareCode, { displayName: name }),
    onSuccess: (joined) => {
      onJoined({
        participantId: joined.participantId,
        displayName: joined.displayName,
        isNewJoin: true,
        sessionNotSaved: joined.storage === 'memoryOnly',
      })
    },
  })

  const serverNameError = serverNameErrorOf(mutation.error)
  const formError = mutation.isError && serverNameError === null ? apiErrorMessage(mutation.error) : undefined

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.isPending) {
      return
    }

    // Joined since the page loaded: adopt that seat rather than creating a second one.
    const saved = participantSessions.loadSession(shareCode)
    if (saved !== null) {
      onJoined({
        participantId: saved.participantId,
        displayName: saved.displayName,
        isNewJoin: false,
        sessionNotSaved: participantSessions.isMemoryOnly(shareCode),
      })
      return
    }

    const result = validateDisplayName(displayName)
    if (!result.ok) {
      setFieldError(validationMessage('displayName', result))
      displayNameRef.current?.focus()
      return
    }
    setFieldError(undefined)
    mutation.mutate(result.value)
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <TextField
        ref={displayNameRef}
        label="Your name"
        name="displayName"
        value={displayName}
        onChange={(value) => {
          setDisplayName(value)
          setFieldError(undefined)
          if (serverNameError !== null) {
            // The server's error was about the name, so editing it clears that error.
            mutation.reset()
          }
        }}
        error={fieldError ?? serverNameError ?? undefined}
        placeholder="How friends will see you"
        autoComplete="nickname"
      />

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

/**
 * The message for a server error about the display name, or null for errors shown for the whole
 * form. The share code comes from the URL and cannot be edited here, so share-code errors (such as
 * GAME_NIGHT_NOT_FOUND) are form-level.
 */
function serverNameErrorOf(error: unknown): string | null {
  if (!isApiError(error)) {
    return null
  }
  switch (error.code) {
    case 'DISPLAY_NAME_TAKEN':
      return apiErrorMessage(error)
    case 'INVALID_INPUT':
      return error.field === 'displayName' ? 'That name wasn’t accepted. Check it and try again.' : null
    default:
      return null
  }
}
