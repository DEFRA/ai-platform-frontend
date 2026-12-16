/**
 * The Help page: how to reach the AI Platform team. There are no guides to
 * link to (D18), so the contact box is all it holds.
 */
const helpController = {
  handler (_request, h) {
    return h.view('help/index', {
      pageTitle: 'Help',
      heading: 'Help'
    })
  }
}

export {
  helpController
}
