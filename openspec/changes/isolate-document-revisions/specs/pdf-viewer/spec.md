# Spec Delta

## MODIFIED Requirements

### Requirement: Text search and navigation

The viewer SHALL support case and regular-expression search, highlight hits, follow internal destinations and HTTP(S) links, and provide back and forward navigation for jumps. Hits and in-flight results SHALL belong to the current query, document and content revision even when the search panel is hidden.

#### Scenario: Visit a search hit

- **WHEN** a reader searches for text with case sensitivity disabled and selects a result
- **THEN** the viewer shows the matching page and highlights the hit.

#### Scenario: Follow an internal link

- **WHEN** a reader follows a page link and then selects Back
- **THEN** the viewer returns to the previous position in the same document.

#### Scenario: Switch during a search

- **WHEN** a reader switches PDFs while a search is running and the old result arrives later
- **THEN** the old hits stay cleared, and the query is available for the next search.

#### Scenario: Edit under a hidden search panel

- **WHEN** the search panel is hidden and the searched document changes revision
- **THEN** its previous highlights disappear.

#### Scenario: Replace the query

- **WHEN** a user changes the search text or options
- **THEN** previous hits disappear immediately.
