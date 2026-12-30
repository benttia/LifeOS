// Reuse the updater's Cargo.lock-pinned verifier for the final distributable.
use minisign_verify::{PublicKey, Signature};
use std::{env, error::Error, fs};

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args().skip(1);
    let key = PublicKey::from_file(args.next().ok_or("missing public key")?)?;
    let sig = Signature::from_file(args.next().ok_or("missing signature")?)?;
    let archive = fs::read(args.next().ok_or("missing app archive")?)?;
    let version = args.next().ok_or("missing app version")?;
    key.verify(&archive, &sig, true)?;
    let signed = sig
        .trusted_comment()
        .split('\t')
        .find_map(|s| s.strip_prefix("version:"));
    if signed != Some(&version) {
        return Err("unexpected signed version".into());
    }
    Ok(())
}
