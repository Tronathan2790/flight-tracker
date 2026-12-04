# Flight Tracker

Track nearby aircraft on the [GitHub Pages site](https://tronathan2790.github.io/flight-tracker/).

## Private AirLabs schedule lookup

With Node.js 22 or later, set the `AIRLABS_API_KEY` environment variable in your local runtime and run `node server.mjs`. Open `http://127.0.0.1:8766/` and select an aircraft. Scheduled departure and arrival appear in airport-local time for matching flights between Mildura and Melbourne or Sydney. The tracker leaves times unavailable when it cannot uniquely match a flight.

AirLabs lookups run only in the loopback server. GitHub Pages and the public Worker do not request AirLabs data. Keep the key outside repository files and browser code.

Run the mock schedule test with `node --test airlabs.test.mjs`.
