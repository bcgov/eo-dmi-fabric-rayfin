import { useState, type FormEvent } from 'react';
import { CheckCircle2, MapPin, Plus, Save, Search, Trash2 } from 'lucide-react';
import { BC_BOUNDS, GEOCODER, isWithinBc, type ProjectInput, type ProjectLocation } from '@rayfin-app/shared';
import { geocodeBcAddress } from '@/lib/geocoder';
import { Button, Form, InlineAlert, TextArea, TextField } from '@bcgov/design-system-react-components';

export type ProjectFormValues = ProjectInput;
type LookupStatus = { state: 'pending' | 'clean' | 'error'; message: string };
interface LocationDraft {
  label: string;
  address: string;
  /** The exact address text the BC Address Geocoder last confirmed as clean. */
  verifiedAddress: string | null;
  latitude: string;
  longitude: string;
  lookup?: LookupStatus;
}
const emptyLocation = (): LocationDraft => ({ label: '', address: '', verifiedAddress: null, latitude: '', longitude: '' });
const needsVerification = (location: LocationDraft) => Boolean(location.address.trim()) && location.address.trim() !== location.verifiedAddress;

interface ProjectFormProps {
  initial?: ProjectFormValues;
  pending: boolean;
  error: string | null;
  onSave: (values: ProjectFormValues) => Promise<void>;
  onCancel: () => void;
}

export function ProjectForm({ initial, pending, error, onSave, onCancel }: ProjectFormProps) {
  const [values, setValues] = useState(
    () => ({
      projectId: initial?.projectId ?? '', name: initial?.name ?? '', description: initial?.description ?? '',
      locations: initial?.locations.map((location): LocationDraft => ({
        label: location.label, address: location.address ?? '', verifiedAddress: location.address ?? null,
        latitude: String(location.latitude), longitude: String(location.longitude),
      })) ?? [emptyLocation()],
    }),
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = {
      projectId: values.projectId.trim(),
      name: values.name.trim(),
      description: values.description.trim(),
      locations: values.locations.map((location): ProjectLocation => {
        const address = location.address.trim();
        return { label: location.label.trim(), ...(address ? { address } : {}), latitude: Number(location.latitude), longitude: Number(location.longitude) };
      }),
    };
    if (!input.projectId || !input.name || input.locations.some((location) => !location.label)) {
      setValidationError('Enter a project ID, a name, and a label for every location.');
      return;
    }
    if (values.locations.some(needsVerification)) {
      setValidationError('Use "Find address" to confirm each street address with the BC Address Geocoder, or clear the address and enter coordinates only.');
      return;
    }
    if (values.locations.some((location) => !location.latitude.trim() || !location.longitude.trim())
      || input.locations.some((location) => !isWithinBc(location.latitude, location.longitude))) {
      setValidationError(`Every location must be in British Columbia: latitude ${BC_BOUNDS.minLatitude} to ${BC_BOUNDS.maxLatitude} and longitude ${BC_BOUNDS.minLongitude} to ${BC_BOUNDS.maxLongitude} (west is negative).`);
      return;
    }
    if (input.locations.length > 10 || JSON.stringify(input.locations).length > 4000) {
      setValidationError('Use up to 10 locations and shorten their combined descriptions to fit within 4,000 stored characters.');
      return;
    }
    setValidationError(null);
    void onSave(input);
  }

  function updateLocation(index: number, patch: Partial<LocationDraft>) {
    setValues((current) => ({ ...current, locations: current.locations.map((location, position) => position === index ? { ...location, ...patch } : location) }));
  }

  async function findAddress(index: number) {
    const address = values.locations[index]?.address.trim();
    if (!address) {
      updateLocation(index, { lookup: { state: 'error', message: 'Enter a street address to look up.' } });
      return;
    }
    updateLocation(index, { lookup: { state: 'pending', message: 'Checking with the BC Address Geocoder...' } });
    const result = await geocodeBcAddress(address);
    if (result.status === 'clean') {
      setValues((current) => ({
        ...current,
        locations: current.locations.map((location, position) => position !== index || location.address.trim() !== address ? location : {
          ...location,
          label: location.label.trim() ? location.label : result.fullAddress,
          address: result.fullAddress,
          verifiedAddress: result.fullAddress,
          latitude: String(result.latitude),
          longitude: String(result.longitude),
          lookup: { state: 'clean', message: `Verified address (score ${result.score}). Coordinates filled from the geocoder.` },
        }),
      }));
      return;
    }
    const message = result.status === 'unclean'
      ? `Not a clean match. Closest result: ${result.fullAddress} (score ${result.score}, ${result.precision.toLowerCase().replace('_', ' ')} precision). Enter a complete civic address, or clear it and use coordinates.`
      : result.status === 'not_found'
        ? 'The BC Address Geocoder found no match for this address.'
        : result.status === 'rate_limited'
          ? `Too many address lookups in a short time. Wait ${Math.ceil(result.retryAfterMs / 1000)} seconds, then try again.`
          : 'The BC Address Geocoder is unavailable. Try again, or clear the address and enter coordinates.';
    setValues((current) => ({
      ...current,
      locations: current.locations.map((location, position) => position !== index || location.address.trim() !== address ? location : { ...location, lookup: { state: 'error', message } }),
    }));
  }

  return (
    <section aria-labelledby="project-form-title" className="registry-inputs mx-auto w-full max-w-form rounded-2xl border border-border bg-card text-foreground">
      <header className="border-b border-border p-600 sm:p-800">
        <p className="mb-200 text-200 font-semibold uppercase tracking-widest text-primary">Project registration</p>
        <h2 id="project-form-title" className="font-heading text-600 font-semibold leading-600">
          {initial ? 'Update project' : 'Create a project'}
        </h2>
        <p className="mt-200 text-muted-foreground">
          {initial ? 'Save a new revision. Previous information stays in the project history.' : 'Bring the essential details together. You can update them and add managers later.'}
        </p>
      </header>
      <div className="p-600 sm:p-800"><Form onSubmit={submit} aria-busy={pending}>
        <fieldset disabled={pending} className="min-w-0 space-y-600">
          <div className="grid items-start gap-500 sm:grid-cols-2">
            <TextField label="Project ID" isRequired isDisabled={pending} maxLength={100} value={values.projectId} onChange={(projectId) => setValues({ ...values, projectId })} autoComplete="off" description="A unique reference for this project." />
            <TextField label="Project name" isRequired isDisabled={pending} maxLength={200} value={values.name} onChange={(name) => setValues({ ...values, name })} autoComplete="off" />
          </div>
          <TextArea label="Project description (optional)" description="Describe the resource activity, scope, and purpose of the project." isDisabled={pending} maxLength={4000} value={values.description} onChange={(description) => setValues({ ...values, description })} />
          <section aria-labelledby="locations-title" className="space-y-400">
            <div className="flex items-start justify-between gap-300">
              <div>
                <h3 id="locations-title" className="flex items-center gap-200 text-400 font-semibold"><MapPin className="icon-size-300 text-primary" />Project locations</h3>
                <p className="mt-100 text-200 text-muted-foreground">Enter WGS84 decimal degrees, with negative longitude for western Canada. Add a street address and choose Find address to fill coordinates from the BC Address Geocoder, or enter coordinates directly for sites without an address. Up to 10 points and 4,000 stored characters in total.</p>
              </div>
              <span className="rounded-full bg-muted px-300 py-100 text-200">{values.locations.length}</span>
            </div>
            {values.locations.map((location, index) => (
              <div className="space-y-300 rounded-lg border border-border bg-secondary p-400" key={index}>
                <div className="flex items-end gap-300">
                  <div className="flex min-w-0 flex-1 flex-col"><TextField label={`Location ${index + 1}`} isRequired isDisabled={pending} maxLength={500} value={location.label} onChange={(label) => updateLocation(index, { label })} /></div>
                  <Button type="button" variant="secondary" isIconButton isDisabled={pending || values.locations.length === 1} aria-label={`Remove location ${index + 1}`} onPress={() => setValues({ ...values, locations: values.locations.filter((_, position) => position !== index) })}>
                    <Trash2 className="icon-size-200" />
                  </Button>
                </div>
                <div className="flex items-end gap-300">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <TextField label={`Address ${index + 1} (optional)`} isDisabled={pending} maxLength={300} autoComplete="off" value={location.address}
                      onChange={(address) => updateLocation(index, { address, lookup: undefined })} aria-describedby={`address-help-${index}`} />
                  </div>
                  <Button type="button" variant="secondary" isDisabled={pending || location.lookup?.state === 'pending' || !location.address.trim()} onPress={() => void findAddress(index)} aria-label={`Find address ${index + 1}`}>
                    <Search className="icon-size-200" />Find address
                  </Button>
                </div>
                <p id={`address-help-${index}`} className="text-200 text-muted-foreground">Civic address in B.C. Accepted when the BC Address Geocoder scores it {GEOCODER.minScore}+ at civic-number or site precision.</p>
                {location.lookup ? (
                  location.lookup.state === 'error'
                    ? <InlineAlert variant="danger" description={location.lookup.message} />
                    : <p role="status" className="flex items-center gap-200 text-200 text-muted-foreground">{location.lookup.state === 'clean' ? <CheckCircle2 className="icon-size-200 text-success" /> : null}{location.lookup.message}</p>
                ) : !needsVerification(location) && location.address.trim()
                  ? <p className="flex items-center gap-200 text-200 text-muted-foreground"><CheckCircle2 className="icon-size-200 text-success" />Verified address.</p>
                  : null}
                <div className="grid items-start gap-500 sm:grid-cols-2">
                  <TextField label={`Latitude ${index + 1}`} inputMode="decimal" isRequired isDisabled={pending} value={location.latitude} onChange={(latitude) => updateLocation(index, { latitude })} description={`Decimal degrees, ${BC_BOUNDS.minLatitude} to ${BC_BOUNDS.maxLatitude}.`} />
                  <TextField label={`Longitude ${index + 1}`} inputMode="decimal" isRequired isDisabled={pending} value={location.longitude} onChange={(longitude) => updateLocation(index, { longitude })} description={`Decimal degrees, ${BC_BOUNDS.minLongitude} to ${BC_BOUNDS.maxLongitude} (west is negative).`} />
                </div>
              </div>
            ))}
            <Button type="button" variant="secondary" isDisabled={pending || values.locations.length >= 10} onPress={() => setValues({ ...values, locations: [...values.locations, emptyLocation()] })}>
              <Plus className="icon-size-200" />Add another location
            </Button>
          </section>
        </fieldset>
        {validationError || error ? <div className="mt-500"><InlineAlert variant="danger" role="alert" description={validationError ?? error ?? undefined} /></div> : null}
        <footer className="mt-600 flex flex-wrap items-center justify-between gap-400 border-t border-border pt-500">
          <p className="text-200 text-muted-foreground">All fields are required except the description and addresses.</p>
          <div className="flex flex-wrap gap-300">
            <Button type="button" variant="secondary" isDisabled={pending} onPress={onCancel}>Cancel</Button>
            <Button type="submit" isDisabled={pending}><Save className="icon-size-200" />{pending ? 'Saving project...' : initial ? 'Save changes' : 'Create project'}</Button>
          </div>
        </footer>
      </Form></div>
    </section>
  );
}
