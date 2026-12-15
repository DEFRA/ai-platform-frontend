/**
 * A GDS styled example about page controller.
 * Provided as an example, remove or modify as required.
 */
const aboutController = {
  handler (_request, h) {
    return h.view('about/index', {
      pageTitle: 'About',
      heading: 'About'
    })
  }
}

export {
  aboutController
}
