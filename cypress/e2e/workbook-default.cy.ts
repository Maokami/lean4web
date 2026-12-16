describe('Playground without a workbook connection', () => {
  it('keeps the regular editor in an iframe with an invalid workbook origin', () => {
    cy.visit(
      '/?workbookParent=%2A&workbookToken=0123456789abcdef0123456789abcdef#project=Stable&code=%23check%20Nat',
    )
    cy.get("nav>select[name='leanVersion']").should('be.visible')
    cy.contains('div.view-line', '#check Nat').type('{end} -- ordinary editor')
    cy.contains('div.view-line', '-- ordinary editor').should('exist')
    cy.hash().should('include', 'codez=')
  })
})
