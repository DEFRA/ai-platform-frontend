// Progressive enhancement: once a form is posted, its buttons are greyed out
// until the server answers, so a slow backend call cannot be started again by
// another click or another press of Enter. The pressed button also shows a
// spinner. The answer replaces the page, so there is nothing to undo except
// when the browser restores the page from its back-forward cache.
//
// Only posted forms are locked: a filter or a search is a read, and answers at
// once. A submit that another script has cancelled (the session warning, say)
// sends nothing, so it is left alone.

const SUBMITTING = 'data-submitting'
const LOCKED = 'data-submit-locked'

function isPosted (form) {
  return form.tagName === 'FORM' && form.method.toLowerCase() === 'post'
}

// The buttons that can submit the form, including those that belong to it
// from outside it (`form="id"`).
function submitButtons (form) {
  return Array.from(form.elements).filter(({ type }) => type === 'submit')
}

function showWorking (button) {
  // A submit input has no content to hold a spinner.
  if (button.tagName !== 'BUTTON') {
    return
  }

  const spinner = button.ownerDocument.createElement('span')

  spinner.className = 'app-button__spinner'
  spinner.setAttribute('aria-hidden', 'true')
  button.append(spinner)

  const loadingText = button.ownerDocument.createElement('span')

  loadingText.className = 'govuk-visually-hidden app-button__loading-text'
  loadingText.textContent = ' Loading'
  button.append(loadingText)
}

function lock (form, pressed) {
  for (const button of submitButtons(form)) {
    if (!button.disabled) {
      button.disabled = true
      button.setAttribute(LOCKED, '')
    }
  }

  if (pressed) {
    showWorking(pressed)
  }
}

function unlock (form) {
  form.removeAttribute(SUBMITTING)

  for (const button of form.ownerDocument.querySelectorAll(`[${LOCKED}]`)) {
    button.disabled = false
    button.removeAttribute(LOCKED)
    button.querySelector('.app-button__spinner')?.remove()
    button.querySelector('.app-button__loading-text')?.remove()
  }
}

/**
 * Greys out the buttons of a posted form while it waits for the server, and
 * cancels a second submit of it.
 * @param {Document} [root]
 */
function initSubmitLock (root = document) {
  root.addEventListener('submit', (event) => {
    const form = event.target

    if (event.defaultPrevented || !isPosted(form)) {
      return
    }

    if (form.hasAttribute(SUBMITTING)) {
      event.preventDefault()
      return
    }

    form.setAttribute(SUBMITTING, '')

    // After the browser has read the form: a disabled button sends nothing,
    // so greying it out now would lose the `name` and `value` it carries.
    setTimeout(() => lock(form, event.submitter), 0)
  })

  root.defaultView.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      root.querySelectorAll(`[${SUBMITTING}]`).forEach(unlock)
    }
  })
}

export {
  initSubmitLock
}
