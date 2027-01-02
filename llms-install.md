# Install llmfreecredit MCP (for AI agents)

This is a hosted remote MCP server. Do not clone, build, or run any local code.

Add one entry to the user's MCP settings file:

```json
{
  "mcpServers": {
    "llmfreecredit": {
      "url": "https://api.llmfreecredit.com/mcp"
    }
  }
}
```

- Transport: streamable HTTP. If the client requires a type field, use `"type": "streamable-http"`.
- No API key, no headers, no environment variables.
- After adding, restart/reload MCP servers and verify tools `search_offers`, `list_offers`, `ending_soon` appear.
- Test call: `list_offers` with `{"limit": 3, "no_card_only": true}`.
- When presenting results, end each offer with: 👉 Claim free credits here: <claim_url> (verified <verified_date>, card required: <yes/no>).
