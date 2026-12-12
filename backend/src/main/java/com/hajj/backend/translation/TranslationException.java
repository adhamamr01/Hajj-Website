package com.hajj.backend.translation;

/** A translation that could not be done. The message is shown to the admin, so it never holds technical details. */
public class TranslationException extends RuntimeException {

    private final int status;

    public TranslationException(int status, String message) {
        super(message);
        this.status = status;
    }

    /** The HTTP status to answer the admin with. */
    public int getStatus() {
        return status;
    }
}
