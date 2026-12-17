const PRIVATE_SCHEME = "r2-private://";

export function portraitStorageReference(bucket: string, key: string) {
  return `${PRIVATE_SCHEME}${bucket}/${key}`;
}

export function resolvePortraitStorageReference(reference: string, config: {
  publicUrl: string;
  publicBucket: string;
  privateBucket?: string;
}) {
  const publicPrefix = config.publicUrl ? `${config.publicUrl.replace(/\/$/, "")}/` : "";
  const privatePrefix = config.privateBucket ? `${PRIVATE_SCHEME}${config.privateBucket}/` : "";

  if (privatePrefix && reference.startsWith(privatePrefix)) {
    return { bucket: config.privateBucket!, key: reference.slice(privatePrefix.length), private: true };
  }
  if (publicPrefix && reference.startsWith(publicPrefix)) {
    return { bucket: config.publicBucket, key: reference.slice(publicPrefix.length), private: false };
  }
  return null;
}

export function isPortraitHiResKey(key: string, portraitId: string) {
  const prefix = `portraits/hires/${portraitId}-v`;
  return key.startsWith(prefix) &&
    /^\d+(?:-[a-f0-9-]{36})?-hires\.png$/.test(key.slice(prefix.length));
}
