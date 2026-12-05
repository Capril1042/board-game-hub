import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type SubmitEvent } from 'react'
import { useNavigate } from 'react-router'

import { isApiError } from '../api/ApiError'
import { apiErrorMessage, validationMessage, type TextFieldName } from '../api/errorMessages'
import { createGameNight } from '../api/gameNights'
import type { CreateGameNightRequest } from '../api/types'
import { validateDisplayName, validateTitle } from '../api/validation'
import { SESSION_NOT_SAVED_STATE, gameNightPath } from '../app/gameNightNavigation'
import { TextField } from './TextField'

type CreateFormField = Extract<TextFieldName, 'title' | 'displayName'>

type FieldErrors = Partial<Record<CreateFormField, string>>

const SERVER_FIELD_MESSAGES: Readonly<Record<CreateFormField, string>> = {
  title: 'That title wasn’t accepted. Check it and try again.',
  displayName: 'That name wasn’t accepted. Check it and try again.',
}

/**
 * Creates a game night with a title and the creator's display name, then opens its page. The API
 * layer saves the participant session; only the share code goes into the URL, and only a
 * "not saved" flag (never a session value) goes into the navigation state.
 */
export function CreateGameNightForm() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const titleRef = useRef<HTMLInputElement>(null)
  const displayNameRef = useRef<HTMLInputElement>(null)

  const mutation = useMutation({
    // Wrapped so TanStack Query's own context argument is not passed as createGameNight's options.
    mutationFn: (input: CreateGameNightRequest) => createGameNight(input),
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

    const titleResult = validateTitle(title)
    const displayNameResult = validateDisplayName(displayName)
    setFieldErrors({
      title: titleResult.ok ? undefined : validationMessage('title', titleResult),
      displayName: displayNameResult.ok ? undefined : validationMessage('displayName', displayNameResult),
    })

    if (!titleResult.ok) {
      titleRef.current?.focus()
      return
    }
    if (!displayNameResult.ok) {
      displayNameRef.current?.focus()
      return
    }
    mutation.mutate({ title: titleResult.value, displayName: displayNameResult.value })
  }

  function errorFor(field: CreateFormField): string | undefined {
    return fieldErrors[field] ?? (serverFieldError === field ? SERVER_FIELD_MESSAGES[field] : undefined)
  }

  /**
   * Clears a field's error once it is edited: its client-side error and, if the server's
   * INVALID_INPUT named this field, that error too. The other field's errors are left alone.
   */
  function clearFieldError(field: CreateFormField) {
    setFieldErrors((errors) => ({ ...errors, [field]: undefined }))
    if (serverFieldError === field) {
      // The server error names only this field, so dropping the failed result affects no other.
      mutation.reset()
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      <TextField
        ref={titleRef}
        label="Game night title"
        name="title"
        value={title}
        onChange={(value) => {
          setTitle(value)
          clearFieldError('title')
        }}
        error={errorFor('title')}
        placeholder="Friday at Sam’s"
        autoComplete="off"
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
        {mutation.isPending ? 'Setting the table…' : 'Create game night'}
      </button>
    </form>
  )
}

/** The form field a server-side INVALID_INPUT points at, if it is one of this form's fields. */
function serverFieldErrorOf(error: unknown): CreateFormField | null {
  if (isApiError(error) && error.code === 'INVALID_INPUT' && (error.field === 'title' || error.field === 'displayName')) {
    return error.field
  }
  return null
}
