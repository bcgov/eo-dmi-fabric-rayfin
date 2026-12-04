//-----------------------------------------------------------------------
// <copyright company="Microsoft Corporation">
//        Copyright (c) Microsoft Corporation.  All rights reserved.
//        Licensed under the MIT license. See LICENSE file in the project root for full license information.
// </copyright>
//-----------------------------------------------------------------------

import { createRoot } from 'react-dom/client';

import { startTelemetry } from './lib/telemetry';
import { Root } from './Root';
import { bootstrapAuth } from './services/rayfin-auth.service';

import './global.css';

const rayfinAuthService = await bootstrapAuth();

createRoot(document.getElementById('root')!).render(
  <Root rayfinAuthService={rayfinAuthService} />
);

// Started after the first render so a slow telemetry backend never delays the app.
// Never rejects: telemetry problems are logged for developers and the app keeps working.
void startTelemetry();
