import {
  createAll,
  Button,
  CharacterCount,
  Checkboxes,
  ErrorSummary,
  Radios,
  ServiceNavigation,
  SkipLink,
  Tabs
} from 'govuk-frontend'

import { initProgressRefresh } from './progress-refresh.js'
import { initSessionTimeout } from './session-timeout.js'
import { initSubmitLock } from './submit-lock.js'
import { initTeamSwitcher } from './team-switcher.js'

createAll(Button)
createAll(CharacterCount)
createAll(Checkboxes)
createAll(ErrorSummary)
createAll(Radios)
createAll(ServiceNavigation)
createAll(SkipLink)
createAll(Tabs)

// Progressive enhancement: a page following a change (a request, an
// environment's page) checks its status again by itself while it is in
// progress.
initProgressRefresh()

// Progressive enhancement: warn before the session ends, and let the person
// stay signed in (the dialog is closed, and the server still ends the
// session, without script).
initSessionTimeout()

// Progressive enhancement: choosing a team in the Environments team selector
// switches to it (without script its "Change team" button does).
initTeamSwitcher()
// How long after a copy the live region says "Copied", and how long it keeps
// saying it. A live region is announced when its text changes, so it is
// emptied first and filled a moment later, and emptied again after a while: a
// second copy is then a change a screen reader announces too (WCAG 4.1.3).
const ANNOUNCE_AFTER_MS = 100
const ANNOUNCED_FOR_MS = 3000
const announcedTimers = new WeakMap()

// A copy button that names a live region (`data-copy-status`) says "Copied"
// there, for a screen reader.
function announceCopied (button) {
  const status = document.getElementById(button.dataset.copyStatus ?? '')

  if (!status) {
    return
  }

  clearTimeout(announcedTimers.get(status))
  status.textContent = ''
  announcedTimers.set(
    status,
    setTimeout(() => {
      status.textContent = 'Copied'
      announcedTimers.set(
        status,
        setTimeout(() => {
          status.textContent = ''
        }, ANNOUNCED_FOR_MS)
      )
    }, ANNOUNCE_AFTER_MS)
  )
}

// Progressive enhancement: reveal and wire up "Copy key" and "Copy code"
// buttons (hidden by default so the readonly key field and the code still
// work with no JavaScript). A field is copied by its value, code by its text.
document.querySelectorAll('[data-copy-target]').forEach((button) => {
  button.hidden = false
  button.addEventListener('click', async () => {
    const source = document.getElementById(button.dataset.copyTarget)
    if (!source) {
      return
    }

    try {
      if (!navigator.clipboard) {
        return
      }

      await navigator.clipboard.writeText(source.value ?? source.textContent)
      announceCopied(button)
    } catch {
      // The browser refused the copy: the field and the code stay selectable.
    }
  })
})

// Progressive enhancement: grey out the buttons of a posted form while it
// waits for the server, so a slow backend call can't be started again by
// repeat clicks.
initSubmitLock()
