import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type SubmitEvent } from 'react'

import { isApiError } from '../api/ApiError'
import { apiErrorMessage, validationMessage } from '../api/errorMessages'
import { addGame } from '../api/gameNights'
import type { GameOption } from '../api/types'
import { trimInput, validateGameName } from '../api/validation'
import { TextField } from './TextField'

interface AddGameFormProps {
  /** The canonical share code of the game night whose page this form is on. */
  readonly shareCode: string
  /** A game was added; the parent shows it and refreshes the overview. */
  readonly onAdded: (option: GameOption) => void
  /** The saved seat is gone (rejected token, or no session); the parent unmounts this form. */
  readonly onSeatLost: () => void
  /** The overview is out of date (the name is already taken); the parent refreshes it. */
  readonly onListStale: () => void
}

/**
 * Adds a game to the game night, by name, as the participant saved for it. The API layer reads the
 * token from the saved session; this component never sees it.
 *
 * The cache is the parent's: a new game is passed to `onAdded`, and nothing is shown before the
 * server confirms it. The field stays editable while a game is being added, so the next name can be
 * typed; it is cleared on success only if it still holds the name that was sent.
 */
export function AddGameForm({ shareCode, onAdded, onSeatLost, onListStale }: AddGameFormProps) {
  const [name, setName] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>(undefined)
  const [addedName, setAddedName] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  const mutation = useMutation({
    // Wrapped so TanStack Query's own context argument is not passed as addGame's options.
    mutationFn: (gameName: string) => addGame(shareCode, { name: gameName }),
    onSuccess: (option, sentName) => {
      onAdded(option)
      // Keep anything typed while the request was in flight.
      setName((current) => (trimInput(current) === sentName ? '' : current))
      setAddedName(option.name)
      nameRef.current?.focus()
    },
    onError: (error) => {
      if (isSeatLost(error)) {
        // The parent unmounts the form; the alert below covers a parent that does not.
        onSeatLost()
        return
      }
      if (isApiError(error) && error.code === 'GAME_OPTION_NAME_TAKEN') {
        onListStale()
      }
      nameRef.current?.focus()
    },
  })

  const serverNameError = serverNameErrorOf(mutation.error)
  const formError = mutation.isError && serverNameError === null ? apiErrorMessage(mutation.error) : undefined

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.isPending) {
      return
    }

    const result = validateGameName(name)
    if (!result.ok) {
      setFieldError(validationMessage('gameName', result))
      setAddedName(null)
      nameRef.current?.focus()
      return
    }
    setFieldError(undefined)
    setAddedName(null)
    mutation.mutate(result.value)
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <TextField
        ref={nameRef}
        label="Add a game"
        name="gameName"
        value={name}
        onChange={(value) => {
          setName(value)
          setFieldError(undefined)
          setAddedName(null)
          if (serverNameError !== null) {
            // The server's error was about the name, so editing it clears that error.
            mutation.reset()
          }
        }}
        error={fieldError ?? serverNameError ?? undefined}
        placeholder="e.g. Ticket to Ride"
        autoComplete="off"
        autoCapitalize="words"
      />

      {formError !== undefined && (
        <p role="alert" className="rounded-xl border border-danger-400/30 bg-danger-400/10 px-4 py-3 text-sm text-danger-300">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={mutation.isPending}
        className="rounded-pill bg-accent-400 px-6 py-3 font-semibold text-night-950 shadow-glow transition hover:bg-accent-300 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 disabled:active:scale-100 sm:self-start"
      >
        {mutation.isPending ? 'Adding…' : 'Add game'}
      </button>

      {/* Always mounted, so a new message is announced. */}
      <p role="status" className="min-h-5 text-sm break-words text-success-400">
        {addedName === null ? '' : `Added ${addedName}.`}
      </p>
    </form>
  )
}

/** The saved seat can no longer act: the server rejected its token, or no session is saved. */
function isSeatLost(error: unknown): boolean {
  return isApiError(error) && (error.code === 'INVALID_PARTICIPANT_TOKEN' || error.code === 'NO_PARTICIPANT_SESSION')
}

/** The message for a server error about the game's name, or null for errors shown for the whole form. */
function serverNameErrorOf(error: unknown): string | null {
  if (!isApiError(error)) {
    return null
  }
  switch (error.code) {
    case 'GAME_OPTION_NAME_TAKEN':
      return apiErrorMessage(error)
    case 'INVALID_INPUT':
      return error.field === 'name' ? 'That name wasn’t accepted. Check it and try again.' : null
    default:
      return null
  }
}
